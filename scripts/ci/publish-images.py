#!/usr/bin/env python3
"""Publish the existing bake graph with bounded, evidence-gated recovery.

No credential changes, cache pruning, image deletion or Terraform execution.
A failed push can leave valid remote manifests. Inspect every immutable tag
before a single retry; unknown registry state must remain a failure.
"""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
import atexit
import base64
import hashlib
import http.client
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

BUILDER = 'shorted-builder'
BAKE_FILE = 'docker-bake.hcl'
MAX_DIAGNOSTICS = 65536
ERROR_LINE = re.compile(r'^#\d+ ERROR:|^ERROR:')
DIGEST = re.compile(r'^sha256:[0-9a-f]{64}$')
# Only the observed registry transport class, never arbitrary build failures.
PUSH_TRANSIENT = re.compile(r'^#\d+ ERROR: failed to push .+: .*?(?:DeadlineExceeded|context deadline exceeded|TLS handshake timeout|i/o timeout|connection reset by peer)', re.M)
PERMANENT = re.compile(r'(?i)permission.?denied|access.?denied|\bdenied\b|unauthorized|unauthenticated|invalid_grant|invalid credential|\bforbidden\b|no space left on device')
MISSING = re.compile(r'(?i)manifest unknown|manifest_unknown|no such manifest|name unknown')
TRANSPORT = re.compile(r'(?i)DeadlineExceeded|context deadline exceeded|TLS handshake timeout|i/o timeout|connection reset by peer|no route to host|connection refused')
TRUNCATED = '[publication output truncated; retry classification unavailable]'
DEFAULT_BATCH_TIMEOUT = 3600
MAX_BATCH_TIMEOUT = 10800


def batch_timeout(value: str | None) -> int:
    """Seconds one bake may run. PUBLISH_BATCH_TIMEOUT_SECONDS raises it for a
    slow uplink; anything unreadable or out of range keeps the default."""
    try:
        seconds = int(value or '')
    except ValueError:
        return DEFAULT_BATCH_TIMEOUT
    return seconds if DEFAULT_BATCH_TIMEOUT <= seconds <= MAX_BATCH_TIMEOUT else DEFAULT_BATCH_TIMEOUT

class PublishError(RuntimeError):
    pass

def retryable(log: str) -> bool:
    if TRUNCATED in log or PERMANENT.search(log) or not PUSH_TRANSIENT.search(log):
        return False
    errors = [line for line in log.splitlines() if ERROR_LINE.match(line)]
    # One known transient push must not conceal another target's unknown error.
    def known_error(line: str) -> bool:
        if PUSH_TRANSIENT.match(line):
            return True
        if re.fullmatch(r'#\d+ ERROR: context cancel(?:ed|led)', line):
            return True
        return bool(re.match(r'^ERROR: (?:target [^:]+: )?failed to solve:', line)
                    and TRANSPORT.search(line))
    return bool(errors) and all(known_error(line) for line in errors)

# --- A registry token for the lookups ---------------------------------------
#
# `gcloud auth configure-docker` makes Docker ask gcloud for a credential on
# every registry call. Each ask starts gcloud and exchanges a token: about eight
# seconds, one at a time however many are asked at once. On the 2026-12-05
# 05:08 deploy all fourteen images were reused, nothing was built, and the step
# still took seven minutes: 56 lookups and re-tags at that price.
#
# With PUBLISH_REGISTRY_TOKEN=1 one access token is fetched and written to a
# private Docker config that only the `docker buildx imagetools` calls use. The
# build and push keep the credential helper, which renews itself over a long
# upload. The token is renewed here after TOKEN_RENEW_AFTER seconds. If it
# cannot be fetched, the lookups use the helper as before.
TOKEN_RENEW_AFTER = 40 * 60
IMAGETOOLS = ['docker', 'buildx', 'imagetools']


class RegistryToken:
    def __init__(self, host: str, fetch, clock=time.monotonic):
        self.host, self.fetch, self.clock = host, fetch, clock
        self.lock = threading.Lock()
        self.directory: str | None = None
        self.written = 0.0
        self.value: str | None = None

    def _write(self) -> bool:
        token = self.fetch()
        if not token:
            return False
        if self.directory is None:
            self.directory = tempfile.mkdtemp(prefix='shorted-registry-')  # 0700
            atexit.register(shutil.rmtree, self.directory, True)
            # `docker buildx` is a CLI plugin, looked up under the config directory.
            plugins = os.path.join(os.environ.get('DOCKER_CONFIG') or os.path.expanduser('~/.docker'), 'cli-plugins')
            if os.path.isdir(plugins):
                os.symlink(plugins, os.path.join(self.directory, 'cli-plugins'))
        auth = base64.b64encode(f'oauth2accesstoken:{token}'.encode()).decode()
        path = os.path.join(self.directory, 'config.json')
        fd = os.open(path + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, 'w') as handle:
            json.dump({'auths': {self.host: {'auth': auth}}}, handle)
        os.replace(path + '.new', path)
        self.written = self.clock()
        self.value = token
        return True

    def environment(self) -> dict[str, str] | None:
        """The environment for a lookup, or None to use the credential helper."""
        with self.lock:
            if self.directory is None or self.clock() - self.written > TOKEN_RENEW_AFTER:
                try:
                    fresh = self._write()
                except OSError:
                    fresh = False
                if not fresh and (self.directory is None or self.clock() - self.written > TOKEN_RENEW_AFTER):
                    return None  # no token, or only one too old to rely on
            return {**os.environ, 'DOCKER_CONFIG': self.directory}

    def bearer(self) -> str | None:
        """The current token, renewed when old, or None. Never printed."""
        return self.value if self.environment() is not None else None


def gcloud_access_token() -> str | None:
    """An access token for the job's identity. Never printed."""
    try:
        done = subprocess.run(['gcloud', 'auth', 'print-access-token'], capture_output=True, text=True, timeout=90)
    except (OSError, subprocess.TimeoutExpired):
        return None
    token = done.stdout.strip()
    return token if done.returncode == 0 and re.fullmatch(r'[A-Za-z0-9._~+/=-]{20,4096}', token) else None


REGISTRY_TOKEN: RegistryToken | None = None


# --- Lookups and re-tags over the registry's own API -------------------------
#
# With the token in use, every image reused and nothing built, the 2026-12-05
# 08:55 deploy still spent 197 s on registry questions: about ten seconds for
# each `docker buildx imagetools` call, 25 to 50 s a batch whatever its size.
# A lookup is one HEAD request and a re-tag is one GET and one PUT per tag of
# a manifest a few kilobytes long, so with PUBLISH_REGISTRY_HTTP=1 they are
# asked of the registry directly, over a few kept-open connections,
# with the same access token (the Artifact Registry cleanup already reads
# manifests this way: scripts/prune-artifact-registry.py).
#
# The answers mean what the imagetools answers meant: a digest, or "missing"
# (404). Anything else (another status, a digest that does not match the
# bytes, a reference this code does not recognise, a network error) is not
# an answer: the call is asked again through imagetools, which decides as
# before. After HTTP_GIVE_UP_AFTER such calls the rest of the run uses
# imagetools only. The build and the push never come through here.
MANIFEST_TYPES = (
    'application/vnd.oci.image.index.v1+json',
    'application/vnd.docker.distribution.manifest.list.v2+json',
    'application/vnd.oci.image.manifest.v1+json',
    'application/vnd.docker.distribution.manifest.v2+json',
)
MAX_MANIFEST_BYTES = 4 * 1024 * 1024
HTTP_TIMEOUT_SECONDS = 30
HTTP_GIVE_UP_AFTER = 3
REPOSITORY_PATH = re.compile(r'^[a-z0-9]+(?:[._-]+[a-z0-9]+)*(?:/[a-z0-9]+(?:[._-]+[a-z0-9]+)*)*$')
TAG = re.compile(r'^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$')


class RegistryUnavailable(Exception):
    """The registry's API gave no usable answer. Carries a short reason, never
    a header or a body."""


class RegistryHTTP:
    def __init__(self, host: str, bearer, connect=None):
        self.host, self.bearer = host, bearer
        self.connect = connect or (lambda: http.client.HTTPSConnection(host, timeout=HTTP_TIMEOUT_SECONDS))
        # Open connections not in use. Workers come and go with each batch and
        # phase; the connections outlive them.
        self.idle: list = []
        self.lock = threading.Lock()
        self.calls = self.fallbacks = 0

    @property
    def usable(self) -> bool:
        return self.fallbacks < HTTP_GIVE_UP_AFTER

    def fell_back(self, reason: str) -> None:
        with self.lock:
            self.fallbacks += 1
            count = self.fallbacks
        print(f'publication registry-http fallback={count} reason={reason}', flush=True)

    @staticmethod
    def discard(connection) -> None:
        try:
            connection.close()
        except OSError:
            pass

    def split(self, ref: str) -> tuple[str, str]:
        """(repository path, tag or digest) of a reference in this registry."""
        prefix = self.host + '/'
        if not ref.startswith(prefix):
            raise RegistryUnavailable('other-registry')
        rest = ref[len(prefix):]
        if '@' in rest:
            path, reference = rest.split('@', 1)
            known = bool(DIGEST.fullmatch(reference))
        else:
            path, _, reference = rest.rpartition(':')
            known = bool(TAG.fullmatch(reference))
        if not known or not REPOSITORY_PATH.fullmatch(path):
            raise RegistryUnavailable('reference-not-recognised')
        return path, reference

    def request(self, method: str, path: str, reference: str, body: bytes | None = None, content_type: str | None = None):
        """(status, Docker-Content-Digest, Content-Type, body)."""
        token = self.bearer()
        if not token:
            raise RegistryUnavailable('no-token')
        headers = {'Authorization': f'Bearer {token}', 'Accept': ', '.join(MANIFEST_TYPES)}
        if content_type:
            headers['Content-Type'] = content_type
        with self.lock:
            self.calls += 1
        # A kept-open connection the registry has closed fails on its next
        # use. Every request here is safe to send twice: a read, or a PUT of
        # the same bytes under the same tag.
        for attempt in (1, 2):
            with self.lock:
                connection = self.idle.pop() if self.idle else None
            if connection is None:
                connection = self.connect()
            try:
                connection.request(method, f'/v2/{path}/manifests/{reference}', body=body, headers=headers)
                response = connection.getresponse()
                data = response.read(MAX_MANIFEST_BYTES + 1)
            except (OSError, http.client.HTTPException):
                self.discard(connection)
                if attempt == 2:
                    raise RegistryUnavailable('network') from None
                continue
            if len(data) > MAX_MANIFEST_BYTES:
                self.discard(connection)  # the rest of the body is unread
                raise RegistryUnavailable('oversized-manifest')
            with self.lock:
                self.idle.append(connection)
            media = (response.getheader('Content-Type') or '').split(';')[0].strip()
            return response.status, response.getheader('Docker-Content-Digest') or '', media, data
        raise AssertionError('unreachable')

    def digest(self, ref: str) -> str | None:
        """The digest a tag points at, or None when the registry has no such tag."""
        path, reference = self.split(ref)
        status, digest, _, _ = self.request('HEAD', path, reference)
        if status == 404:
            return None
        if status != 200:
            raise RegistryUnavailable(f'status-{status}')
        if not DIGEST.fullmatch(digest):
            raise RegistryUnavailable('no-digest-header')
        return digest

    def retag(self, source: str, tags: list[str]) -> None:
        """Point tags at source (repository@digest), in the same repository."""
        path, digest = self.split(source)
        if not DIGEST.fullmatch(digest):
            raise RegistryUnavailable('source-not-a-digest')
        targets = [self.split(tag) for tag in tags]
        if not targets or any(other != path or not TAG.fullmatch(name) for other, name in targets):
            raise RegistryUnavailable('tag-in-another-repository')
        status, _, media, body = self.request('GET', path, digest)
        if status != 200:
            raise RegistryUnavailable(f'status-{status}')
        if media not in MANIFEST_TYPES or 'sha256:' + hashlib.sha256(body).hexdigest() != digest:
            raise RegistryUnavailable('manifest-does-not-match-digest')
        for _, name in targets:
            status, written, _, _ = self.request('PUT', path, name, body=body, content_type=media)
            if status not in (200, 201):
                raise RegistryUnavailable(f'status-{status}')
            if written != digest:
                raise RegistryUnavailable('tag-written-on-another-digest')


REGISTRY_HTTP: RegistryHTTP | None = None


def registry_http(run) -> RegistryHTTP | None:
    """The HTTP path, for real registry calls only: a caller that supplies its
    own runner (a test, a dry run) gets exactly the commands it expects."""
    return REGISTRY_HTTP if run is command and REGISTRY_HTTP is not None and REGISTRY_HTTP.usable else None




def command(args: list[str], timeout: int, stream: bool = False) -> tuple[int, str]:
    env = REGISTRY_TOKEN.environment() if REGISTRY_TOKEN is not None and args[:3] == IMAGETOOLS else None
    # File-backed output bounds memory even for a very verbose build.
    with tempfile.TemporaryFile(mode='w+b') as output:
        started = time.monotonic()
        process = subprocess.Popen(args, stdout=output, stderr=subprocess.STDOUT,
                                   start_new_session=True, env=env)
        try:
            while True:
                remaining = timeout - (time.monotonic() - started)
                if remaining <= 0:
                    raise subprocess.TimeoutExpired(args, timeout)
                try:
                    code = process.wait(timeout=min(30, remaining))
                    break
                except subprocess.TimeoutExpired:
                    if stream:
                        print(f'publication command still running elapsed={int(time.monotonic()-started)}s', flush=True)
        except (subprocess.TimeoutExpired, KeyboardInterrupt) as exc:
            # Terminate only this command's process group, including the
            # Buildx CLI child. Never leave a retry racing an orphaned client.
            try:
                os.killpg(process.pid, signal.SIGTERM)
                process.wait(timeout=10)
            except ProcessLookupError:
                pass
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
            raise PublishError('Command interrupted or timed out; outcome is unknown. Reconcile before retrying.') from exc
        size = output.tell()
        output.seek(max(0, size - MAX_DIAGNOSTICS))
        tail = output.read().decode('utf-8', errors='replace')
        diagnostics = tail
        if stream and code:
            # Collect errors from the whole build. Ordinary progress can put
            # more than 64 KiB between independent errors in a single bake.
            diagnostics = build_diagnostics(output)
        elif size > MAX_DIAGNOSTICS:
            diagnostics = TRUNCATED + '\n' + tail
    if stream:
        print('\n'.join(tail.splitlines()[-100:]), flush=True)
    return code, diagnostics


def build_diagnostics(output) -> str:
    output.seek(0)
    errors = []
    size = 0
    while raw := output.readline(MAX_DIAGNOSTICS + 1):
        if len(raw) > MAX_DIAGNOSTICS:
            return TRUNCATED
        line = raw.decode('utf-8', errors='replace').strip()
        if not (ERROR_LINE.match(line) or PERMANENT.search(line)):
            continue
        size += len(raw)
        if size > MAX_DIAGNOSTICS:
            return TRUNCATED
        errors.append(line)
    return '\n'.join(errors)


def targets_from_plan(plan: dict, registry: str, image_tag: str) -> dict[str, str]:
    targets = plan.get('target')
    if not isinstance(targets, dict) or not targets:
        raise PublishError('Bake did not return a nonempty target map.')
    result = {}
    for name, target in targets.items():
        if not re.fullmatch(r'[a-z][a-z0-9-]*', name):
            raise PublishError('Unexpected bake target name.')
        expected = f'{registry}/{name}:{image_tag}'
        if expected not in target.get('tags', []):
            raise PublishError(f'{name}: exact release tag is absent from bake configuration.')
        result[name] = expected
    return result

def inspect_tag(ref: str, run=command, http: RegistryHTTP | None = None) -> str | None:
    http = http or registry_http(run)
    if http is not None:
        try:
            return http.digest(ref)
        except RegistryUnavailable as exc:
            http.fell_back(str(exc))  # not an answer: imagetools decides below
    code, output = run(['docker', 'buildx', 'imagetools', 'inspect', ref,
                        '--format', '{{json .Manifest}}'], timeout=45)
    if code:
        diagnostic = output.strip()
        missing_ref = f'ERROR: {ref}: not found'
        if ('\n' not in diagnostic and (diagnostic == missing_ref or MISSING.search(diagnostic))
                and not PERMANENT.search(diagnostic) and not TRANSPORT.search(diagnostic)
                and TRUNCATED not in diagnostic):
            return None
        # Do not turn an auth failure/network timeout into a missing image.
        raise PublishError('Registry inspection is inconclusive; automatic retry is stopped.')
    try:
        digest = json.loads(output)['digest']
    except (ValueError, KeyError, TypeError) as exc:
        raise PublishError('Registry returned no verifiable manifest digest.') from exc
    if not isinstance(digest, str) or not DIGEST.fullmatch(digest):
        raise PublishError('Registry returned an invalid manifest digest.')
    return digest

# Waits before asking again after an inconclusive answer, in seconds.
INCONCLUSIVE_WAITS = (3, 8)


def inspect_tag_again(ref: str, run=command, sleep=time.sleep) -> str | None:
    """inspect_tag, asked again when the answer is inconclusive.

    Registry calls for a batch's targets run at once, each through the
    registry's credential helper. A helper that fails under that load, or a
    connection that times out, is not an answer about the image: after a
    successful push it must not turn a published batch into a failed build.
    "Present" and "missing" are answers and are returned the first time."""
    for wait in (*INCONCLUSIVE_WAITS, None):
        try:
            return inspect_tag(ref, run)
        except PublishError:
            if wait is None:
                raise
            sleep(wait)
    raise AssertionError('unreachable')


def reconcile(targets: dict[str, str], run=command) -> dict[str, str | None]:
    found = {}
    for name, ref in targets.items():
        found[name] = inspect_tag(ref, run)
        # No hostname, account identifiers, tokens or runtime inventory printed.
        print(f'publication target={name} state={"present" if found[name] else "missing"}', flush=True)
    return found

# Registry questions for different targets are independent, and each one costs
# about nine seconds through the registry's credential helper: asked one at a
# time they took five of the thirteen minutes of the 2026-12-05 04:00 deploy
# (2m53s to re-tag four unchanged images). They are asked together, and each
# target's lines are printed in target order once all have answered.
REGISTRY_WORKERS = 4


def for_each_target(names, work):
    """Run work(name) -> (lines, value) for every name at once. Prints every
    name's lines in the order given, then returns {name: value}. An exception
    from any name is raised after the lines of the names before it."""
    names = list(names)
    with ThreadPoolExecutor(max_workers=REGISTRY_WORKERS) as pool:
        futures = [pool.submit(work, name) for name in names]
    results = {}
    for name, future in zip(names, futures):
        lines, value = future.result()
        for line in lines:
            print(line, flush=True)
        results[name] = value
    return results


def verify(targets: dict[str, str], metadata: dict, run=command) -> None:
    def one(name):
        expected = metadata.get(name, {}).get('containerimage.digest')
        if not isinstance(expected, str) or not DIGEST.fullmatch(expected):
            raise PublishError(f'{name}: successful bake lacks a verified output digest.')
        if inspect_tag_again(targets[name], run) != expected:
            raise PublishError(f'{name}: remote tag does not match this bake output.')
        return [f'publication target={name} verified=true'], None
    for_each_target(targets, one)

# --- Reuse of an image whose inputs have not changed -------------------------
#
# Every image was rebuilt and uploaded on every deploy, whatever the commit
# touched: the three Python images and take-writer on 34 of 37 merges that
# changed none of their files (2026-11-21 to 12-05), over a 25 Mbps line.
#
# With PUBLISH_REUSE=1 a target's inputs are fingerprinted and the published
# image is tagged `src-<fingerprint>` beside its release tag. A later deploy
# with the same fingerprint points its release tag at that digest in the
# registry and builds nothing. The fingerprint covers:
#   - the target's bake definition (Dockerfile path, target, args, platforms,
#     contexts), without its tags;
#   - the git tree of every build context at HEAD, so every tracked file the
#     build can read, the Dockerfile included;
#   - the ISO week, so a base image tag that moved (alpine:3.19, an apt-get
#     update) is picked up within a week at the latest.
# Anything not provable falls back to building: a context that is not a clean
# tracked directory, a registry answer that is not a plain "present", a
# registry-side tag whose digest differs from the image it was made from.
REUSE_TAG = re.compile(r'^src-[0-9a-f]{32}$')


def git_tree(path: str, run=command) -> str | None:
    """The git tree id of a tracked directory at HEAD, or None when the build
    could read something HEAD does not hold (untracked or modified files)."""
    code, status = run(['git', 'status', '--porcelain', '--ignored=no', '--', path], timeout=60)
    if code or status.strip():
        return None
    code, tree = run(['git', 'rev-parse', '--verify', '--quiet', f'HEAD:{path}'], timeout=30)
    tree = tree.strip()
    if code or not re.fullmatch(r'[0-9a-f]{40,64}', tree):
        return None
    return tree


# --- Narrow inputs for an image built from prebuilt binaries ----------------
#
# The Go images share one build context (`services`), so its git tree changes
# with any file under it and all ten would rebuild together. When the deploy
# compiles the binaries on the runner (GO_PREBUILT, the `prebuilt` named
# context), an image's real inputs are fewer: its Dockerfile, the binaries its
# stage copies and the context files its stage copies. Those are read out of
# the Dockerfile here. The reading is refusal-first: any instruction it does not
# fully understand (ADD, a wildcard, a variable in a path, a bind mount of the
# context, a heredoc, `COPY . .`) returns None and the caller falls back to the
# whole context tree plus every binary, which is always correct.
PREBUILT_CONTEXT = 'prebuilt'
_ARG = re.compile(r'\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?')
_SAFE_PATH = re.compile(r'^[A-Za-z0-9._/-]+$')
_BINARY = re.compile(r'^/out/([A-Za-z0-9._-]+)$')


def dockerfile_stages(text: str) -> tuple[dict[str, dict], dict[str, str]] | None:
    """Stages by name, in order, and the ARG defaults declared before the first
    FROM. None when the file uses something this reader does not handle."""
    lines, current = [], ''
    for raw in text.splitlines():
        stripped = raw.strip()
        if not current and (not stripped or stripped.startswith('#')):
            continue
        if stripped.startswith('#'):
            continue  # a comment inside a continued instruction
        if stripped.endswith('\\'):
            current += stripped[:-1] + ' '
            continue
        lines.append((current + stripped).strip())
        current = ''
    if current:
        return None
    stages: dict[str, dict] = {}
    defaults: dict[str, str] = {}
    stage = None
    for line in lines:
        op, _, rest = line.partition(' ')
        op, rest = op.upper(), rest.strip()
        if '<<' in rest and op in ('RUN', 'COPY', 'ADD'):
            return None
        if op == 'ARG' and stage is None:
            name, _, value = rest.partition('=')
            defaults[name.strip()] = value.strip().strip('"\'')
            continue
        if op == 'FROM':
            words = [w for w in rest.split() if not w.startswith('--')]
            if not words or (len(words) not in (1, 3)) or (len(words) == 3 and words[1].upper() != 'AS'):
                return None
            name = words[2] if len(words) == 3 else f'#{len(stages)}'
            if name in stages:
                return None
            stage = stages[name] = {'base': words[0], 'instructions': []}
            continue
        if stage is None:
            return None
        stage['instructions'].append((op, rest))
    return stages, defaults


def stage_inputs(stages: dict[str, dict], name: str, args: dict[str, str], seen: frozenset = frozenset()):
    """(binaries, context paths) a stage's image is made from, following its
    base and every stage it copies or mounts from. None: cannot be narrowed."""
    if name in seen or name not in stages:
        return None
    seen = seen | {name}
    binaries: set[str] = set()
    paths: set[str] = set()

    def resolve(ref: str) -> str | None:
        missing = [m for m in _ARG.findall(ref) if m not in args]
        return None if missing else _ARG.sub(lambda m: args[m.group(1)], ref)

    def include(ref: str, sources: list[str] | None) -> bool:
        """Fold in what `ref` (a stage, the prebuilt context, or an image) gives."""
        ref = resolve(ref)
        if ref is None:
            return False
        if ref == PREBUILT_CONTEXT:
            if sources is None:
                return False  # the whole prebuilt context as a base or a mount
            for source in sources:
                match = _BINARY.fullmatch(source)
                if not match:
                    return False
                binaries.add(match.group(1))
            return True
        if ref in stages:
            stage = stages[ref]
            if not stage['instructions'] and resolve(stage['base']) == PREBUILT_CONTEXT:
                return include(PREBUILT_CONTEXT, sources)  # an alias of the prebuilt context
            inner = stage_inputs(stages, ref, args, seen)
            if inner is None:
                return False
            binaries.update(inner[0]); paths.update(inner[1])
            return True
        return True  # an image reference: pinned by the Dockerfile's own text

    stage = stages[name]
    if not include(stage['base'], None):
        return None
    for op, rest in stage['instructions']:
        if op in ('ADD', 'ONBUILD'):
            return None
        if op == 'COPY':
            words = rest.split()
            flags = [w for w in words if w.startswith('--')]
            operands = [w for w in words if not w.startswith('--')]
            if len(operands) < 2 or rest.lstrip().startswith('['):
                return None
            sources = operands[:-1]
            source_ref = next((f.split('=', 1)[1] for f in flags if f.startswith('--from=')), None)
            if source_ref is not None:
                if not include(source_ref, sources):
                    return None
                continue
            for source in sources:
                clean = os.path.normpath(source)
                if (not _SAFE_PATH.fullmatch(source) or clean in ('.', '..') or clean.startswith(('/', '../'))):
                    return None
                paths.add(clean)
        if op == 'RUN':
            for mount in re.findall(r'--mount=(\S+)', rest):
                options = dict(part.partition('=')[::2] for part in mount.split(','))
                if options.get('type', 'bind') != 'bind':
                    continue
                if 'from' not in options or not include(options['from'], None):
                    return None  # a bind mount of the build context, or of the prebuilt one
    return binaries, paths


def file_sha256(path: Path) -> str | None:
    try:
        digest = hashlib.sha256()
        with path.open('rb') as handle:
            for block in iter(lambda: handle.read(1 << 20), b''):
                digest.update(block)
        return digest.hexdigest()
    except OSError:
        return None


def git_object(path: str, run=command) -> str | None:
    """git_tree for a path that may be a file: its object id at HEAD when the
    working copy holds exactly that."""
    return git_tree(path, run)


def prebuilt_inputs(target: dict, context: str, prebuilt: str, run=command) -> dict | None:
    """What a target built from prebuilt binaries is made of, or None when even
    the fallback cannot pin it."""
    out = Path(prebuilt) / 'out'
    dockerfile = os.path.normpath(os.path.join(context, target.get('dockerfile') or 'Dockerfile'))
    narrow = None
    try:
        parsed = dockerfile_stages(Path(dockerfile).read_text())
    except OSError:
        parsed = None
    if parsed is not None:
        stages, defaults = parsed
        args = {**defaults, **{k: str(v) for k, v in (target.get('args') or {}).items()}}
        name = target.get('target') or (list(stages)[-1] if stages else '')
        narrow = stage_inputs(stages, name, args)
    if narrow is not None:
        binaries, paths = narrow
        blob = git_object(dockerfile, run)
        # .dockerignore decides which of those files the build can see.
        ignore = os.path.join(context, '.dockerignore')
        if os.path.exists(ignore):
            paths = paths | {'.dockerignore'}
        files = {path: git_object(os.path.normpath(os.path.join(context, path)), run) for path in sorted(paths)}
        hashes = {binary: file_sha256(out / binary) for binary in sorted(binaries)}
        if blob is not None and all(files.values()) and all(hashes.values()):
            return {'scope': 'narrow', 'dockerfile': blob, 'files': files, 'binaries': hashes}
    # Fallback: everything the context holds, and every binary.
    tree = git_tree(context, run)
    try:
        hashes = {entry.name: file_sha256(entry) for entry in sorted(out.iterdir()) if entry.is_file()}
    except OSError:
        return None
    if tree is None or not hashes or not all(hashes.values()):
        return None
    return {'scope': 'context', 'tree': tree, 'binaries': hashes}


def fingerprint(target: dict, week: str, run=command) -> str | None:
    """The reuse tag for one bake target, or None when its inputs cannot all be
    pinned to tracked content."""
    # Tags name the release; the cache settings name where layers are kept.
    # Neither changes what is built.
    definition = {key: value for key, value in target.items() if key not in ('tags', 'cache-from', 'cache-to')}
    context = target.get('context') or '.'
    named = dict(target.get('contexts') or {})
    prebuilt = named.pop(PREBUILT_CONTEXT, None)
    trees: list = []
    for path in ([] if prebuilt is not None else [context]) + list(named.values()):
        if not isinstance(path, str) or '://' in path or path.startswith('target:'):
            return None
        tree = git_tree(os.path.normpath(path), run)
        if tree is None:
            return None
        trees.append(tree)
    if prebuilt is not None:
        if not isinstance(prebuilt, str) or not isinstance(context, str) or '://' in context:
            return None
        inputs = prebuilt_inputs(target, os.path.normpath(context), prebuilt, run)
        if inputs is None:
            return None
        trees.append(inputs)
    material = json.dumps({'definition': definition, 'trees': trees, 'week': week}, sort_keys=True)
    return 'src-' + hashlib.sha256(material.encode()).hexdigest()[:32]


def retag(source: str, tags: list[str], run=command, http: RegistryHTTP | None = None) -> bool:
    """Point tags at an existing image in the registry. No layer is uploaded."""
    http = http or registry_http(run)
    if http is not None:
        try:
            http.retag(source, tags)
            return True
        except RegistryUnavailable as exc:
            # Some tags may be written; imagetools writes them all again.
            http.fell_back(str(exc))
    args = ['docker', 'buildx', 'imagetools', 'create']
    for tag in tags:
        args += ['--tag', tag]
    code, _ = run([*args, source], timeout=120)
    return code == 0


def reuse_published(plan: dict, targets: dict[str, str], registry: str, week: str, run=command,
                    published: dict[str, str] | None = None) -> dict[str, str | None]:
    """Reuse every target whose fingerprint is already published. Returns each
    target's reuse tag (None: no fingerprint) for the targets still to build,
    and adds each reused target's digest to `published`."""
    def one(name):
        """(lines, (reuse tag, the reused digest or None))."""
        release, target = targets[name], plan['target'][name]
        # Where a reused target's time goes, phase by phase: with every image
        # reused the 2026-12-05 08:55 deploy still spent 197 s here.
        spent: dict[str, float] = {}

        def timed(phase, work):
            started = time.monotonic()
            try:
                return work()
            finally:
                spent[phase] = spent.get(phase, 0.0) + time.monotonic() - started

        def done(outcome, value):
            timing = ' '.join(f'{phase}={seconds:.1f}s' for phase, seconds in spent.items())
            return [f'publication target={name} {outcome}', f'publication target={name} timing {timing}'], value
        try:
            tag = timed('fingerprint', lambda: fingerprint(target, week, run))
        except PublishError:
            tag = None
        if tag is None:
            return done('reuse=no reason=inputs-not-pinned', (None, None))
        try:
            digest = timed('lookup', lambda: inspect_tag_again(f'{registry}/{name}:{tag}', run))
        except PublishError:
            return done('reuse=no reason=registry-inconclusive', (tag, None))
        if digest is None:
            return done('reuse=no reason=inputs-changed', (tag, None))
        wanted = [t for t in target.get('tags', []) if isinstance(t, str)]
        try:
            ok = (release in wanted and timed('retag', lambda: retag(f'{registry}/{name}@{digest}', wanted, run))
                  and timed('confirm', lambda: all(inspect_tag_again(t, run) == digest for t in wanted)))
        except PublishError:
            ok = False
        if not ok:
            # The release tag may now point at the reused digest or not exist;
            # the build below publishes it either way.
            return done('reuse=no reason=retag-unverified', (tag, None))
        return done('reuse=yes verified=true', (tag, digest))

    results = for_each_target(targets, one)
    if published is not None:
        published.update({name: digest for name, (_, digest) in results.items() if digest})
    return {name: tag for name, (tag, digest) in results.items() if not digest}


def record_reuse_tags(to_build: dict[str, str | None], metadata: dict, registry: str, run=command) -> None:
    """Tag what was just built with its fingerprint. Best effort: a tag that is
    not written costs the next deploy a rebuild, never a wrong image."""
    def one(name):
        tag = to_build[name]
        digest = metadata.get(name, {}).get('containerimage.digest')
        if tag is None or not REUSE_TAG.fullmatch(tag) or not isinstance(digest, str) or not DIGEST.fullmatch(digest):
            return [], None
        try:
            written = retag(f'{registry}/{name}@{digest}', [f'{registry}/{name}:{tag}'], run)
        except PublishError:
            written = False
        return ([] if written else [f'publication target={name} reuse-tag=not-written']), None
    for_each_target(to_build, one)


def publish_batch(batch: str, registry: str, image_tag: str, run, sleep, reuse: bool = False, week: str = '',
                  published: dict[str, str] | None = None) -> None:
    """Publish one batch. `published` collects the verified digest of every
    target the batch leaves under its release tag, built or reused."""
    bake = ['docker', 'buildx', 'bake', '--file', BAKE_FILE, '--builder', BUILDER]
    # Quiet progress keeps Buildx diagnostics out of the JSON response.
    code, raw = run([*bake, '--progress', 'quiet', '--print', batch], timeout=60)
    if code:
        raise PublishError(f'{batch}: unable to inspect the bake graph.')
    try:
        plan = json.loads(raw)
        targets = targets_from_plan(plan, registry, image_tag)
    except ValueError as exc:
        raise PublishError(f'{batch}: bake configuration was not valid JSON.') from exc
    to_build: dict[str, str | None] = {}
    # The batch name is built when nothing is reused, as before. A subset is
    # named target by target.
    selection = [batch]
    if reuse:
        to_build = reuse_published(plan, targets, registry, week, run, published)
        if not to_build:
            print(f'publication batch={batch} reused={len(targets)} built=0', flush=True)
            return
        if len(to_build) < len(targets):
            selection = sorted(to_build)
            targets = {name: targets[name] for name in selection}
    with tempfile.TemporaryDirectory(prefix='shorted-publish-') as directory:
        for attempt in (1, 2):
            metadata_path = Path(directory) / f'metadata-{attempt}.json'
            print(f'publication batch={batch} attempt={attempt}/2 targets={len(targets)} builder={BUILDER}', flush=True)
            code, log = run([*bake, '--push', '--progress', 'plain',
                             '--metadata-file', str(metadata_path), *selection],
                            timeout=batch_timeout(os.environ.get('PUBLISH_BATCH_TIMEOUT_SECONDS')), stream=True)
            if code == 0:
                try:
                    metadata = json.loads(metadata_path.read_text())
                except (OSError, ValueError) as exc:
                    raise PublishError(f'{batch}: bake succeeded without readable publication metadata.') from exc
                verify(targets, metadata, run)
                if published is not None:
                    # verify() has just held each release tag to this digest.
                    published.update({name: metadata[name]['containerimage.digest'] for name in targets})
                record_reuse_tags(to_build, metadata, registry, run)
                return
            if attempt == 2 or not retryable(log):
                raise PublishError(f'{batch}: image publication failed; no further automatic attempt is allowed.')
            reconcile(targets, run)
            print(f'{batch}: transient registry push failure; one retry with the same builder/cache and inputs in 10s.', flush=True)
            sleep(10)


def publish(registry: str, image_tag: str, batches: list[str], run=command, sleep=time.sleep,
            reuse: bool = False, week: str = '') -> dict[str, str]:
    """Publish every batch. Returns {target: digest} for every image now under
    the release tag; the deploy pins Terraform to these."""
    if not registry or not image_tag or image_tag == 'latest' or any(c.isspace() for c in registry + image_tag):
        raise PublishError('REGISTRY and an exact non-latest IMAGE_TAG are required.')
    if not batches or any(not re.fullmatch(r'[a-z][a-z0-9-]*', batch) for batch in batches):
        raise PublishError('At least one named bake batch is required.')
    if reuse and not re.fullmatch(r'\d{4}-W\d{2}', week):
        raise PublishError('Image reuse needs the ISO week of this publication.')
    published: dict[str, str] = {}
    for batch in batches:
        publish_batch(batch, registry, image_tag, run, sleep, reuse, week, published)
    return published


if __name__ == '__main__':
    try:
        if os.environ.get('PUBLISH_REGISTRY_TOKEN') == '1' and os.environ.get('REGISTRY'):
            REGISTRY_TOKEN = RegistryToken(os.environ['REGISTRY'].split('/')[0], gcloud_access_token)
            print(f'publication registry-lookups={"token" if REGISTRY_TOKEN.environment() else "credential-helper"}', flush=True)
            # http.client does not read the proxy variables Docker honours.
            proxied = any(os.environ.get(name) for name in ('HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy'))
            if os.environ.get('PUBLISH_REGISTRY_HTTP') == '1' and proxied:
                print('publication registry-calls=imagetools reason=proxy-configured', flush=True)
            elif os.environ.get('PUBLISH_REGISTRY_HTTP') == '1' and REGISTRY_TOKEN.bearer():
                print('publication registry-calls=http', flush=True)
                REGISTRY_HTTP = RegistryHTTP(REGISTRY_TOKEN.host, REGISTRY_TOKEN.bearer)
                atexit.register(lambda: print(
                    f'publication registry-http calls={REGISTRY_HTTP.calls} fallbacks={REGISTRY_HTTP.fallbacks}', flush=True))
        digests = publish(os.environ.get('REGISTRY', ''), os.environ.get('IMAGE_TAG', ''), sys.argv[1:],
                          reuse=os.environ.get('PUBLISH_REUSE') == '1', week=time.strftime('%G-W%V', time.gmtime()))
        # Digests are not secret: they are the public names of the images.
        if os.environ.get('PUBLISH_DIGESTS_FILE'):
            Path(os.environ['PUBLISH_DIGESTS_FILE']).write_text(json.dumps(digests, sort_keys=True))
            print(f'publication digests={len(digests)} recorded', flush=True)
    except PublishError as exc:
        print(f'::error::{exc}', file=sys.stderr)
        sys.exit(1)
