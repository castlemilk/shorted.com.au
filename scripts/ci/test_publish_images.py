from contextlib import redirect_stdout
import io
import importlib.util
import json
import re
from pathlib import Path
import tempfile
import sys
import unittest

spec = importlib.util.spec_from_file_location('publish_images', Path(__file__).with_name('publish-images.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
m.INCONCLUSIVE_WAITS = (0, 0)  # the retries themselves are under test, not their waits
D = 'sha256:' + 'a' * 64
E = 'sha256:' + 'b' * 64
TRANSIENT = '#158 ERROR: failed to push registry.test/shorts:main-abc: failed to authorize: DeadlineExceeded: context deadline exceeded\nERROR: target shorts: failed to solve: DeadlineExceeded: context deadline exceeded'

class Fake:
    def __init__(self, outcomes=(0,), inspection=(0, json.dumps({'digest': D})), bad_metadata=False,
                 batches=None, failure=TRANSIENT):
        self.calls = []
        self.outcomes = list(outcomes)
        self.inspection = inspection
        self.bad_metadata = bad_metadata
        self.batches = batches or {'go-core': ('shorts',)}
        self.failure = failure

    def __call__(self, args, **kwargs):
        self.calls.append((args, kwargs))
        if 'inspect' in args:
            return self.inspection
        names = self.batches[args[-1]]
        if '--print' in args:
            return 0, json.dumps({'target': {
                name: {'tags': [f'registry.test/{name}:main-abc', f'registry.test/{name}:latest']}
                for name in names
            }})
        result = self.outcomes.pop(0)
        if not result:
            path = Path(args[args.index('--metadata-file')+1])
            digest = E if self.bad_metadata else D
            path.write_text(json.dumps({name: {'containerimage.digest': digest} for name in names}))
        return result, self.failure if result else 'build done'

    def builds(self):
        return [args for args, _ in self.calls if '--push' in args]

class Tests(unittest.TestCase):
    def test_real_command_success_and_timeout(self):
        code, text = m.command([sys.executable, '-c', 'print("ok")'], timeout=2)
        self.assertEqual((code,text.strip()),(0,'ok'))
        with self.assertRaises(m.PublishError):
            m.command([sys.executable,'-c','import time; time.sleep(5)'],timeout=.1)
    def test_success_verifies_remote_digest(self):
        f=Fake();m.publish('registry.test','main-abc',['go-core'],f);self.assertEqual(len(f.builds()),1)
        self.assertTrue(any('inspect' in a for a,k in f.calls))
    def test_transient_reconciles_before_one_cached_retry(self):
        f=Fake((1,0));wait=[];m.publish('registry.test','main-abc',['go-core'],f,wait.append)
        self.assertEqual(len(f.builds()),2);self.assertEqual(wait,[10]);self.assertTrue(all('--no-cache' not in a for a in f.builds()))
        commands=[a for a,k in f.calls];self.assertIn('inspect',commands[2]);self.assertEqual(commands[1][commands[1].index('--builder')+1],'shorted-builder')
    def test_multi_target_batch_reconciles_only_its_tags_before_retry(self):
        batches = {'go-core': ('shorts',), 'go-browser': ('asx-discovery', 'shorted-jobs-browser'),
                   'enrichment-processor': ('enrichment-processor',)}
        fake = Fake((0, 1, 0, 0), batches=batches)
        m.publish('registry.test', 'main-abc', list(batches), fake, lambda _: None)
        self.assertEqual([args[-1] for args in fake.builds()],
                         ['go-core', 'go-browser', 'go-browser', 'enrichment-processor'])
        for args in fake.builds():
            self.assertEqual(args[args.index('--builder') + 1], 'shorted-builder')
        commands = [args for args, _ in fake.calls]
        first, second = [i for i, args in enumerate(commands) if '--push' in args and args[-1] == 'go-browser']
        resumed = commands[first + 1:second]
        self.assertEqual([args[args.index('inspect') + 1] for args in resumed],
                         ['registry.test/asx-discovery:main-abc', 'registry.test/shorted-jobs-browser:main-abc'])
        self.assertEqual([args[-1] for args in commands if '--print' in args], list(batches))

    def test_permanent_and_mixed_errors_stop_the_release_after_one_attempt(self):
        batches = {'go-core': ('shorts',), 'go-browser': ('asx-discovery',), 'python': ('report-extractor',)}
        for failure in ['#4 ERROR: compiler failed', TRANSIENT + '\n#7 ERROR: unknown failure']:
            fake = Fake((0, 1), batches=batches, failure=failure)
            with self.assertRaises(m.PublishError):
                m.publish('registry.test', 'main-abc', list(batches), fake, self.fail)
            self.assertEqual([args[-1] for args in fake.builds()], ['go-core', 'go-browser'])

    def test_diagnostics_preserve_errors_across_verbose_progress(self):
        for extra, expected in [('', True), ('#14 ERROR: unknown failure', False)]:
            script = 'import sys; print(' + repr(extra) + '); print("progress\\n"*14000); print(' + repr(TRANSIENT) + '); sys.exit(1)'
            with redirect_stdout(io.StringIO()):
                code, output = m.command([sys.executable, '-c', script], timeout=2, stream=True)
            self.assertEqual(code, 1)
            self.assertEqual(m.retryable(output), expected)

    def test_retry_is_bounded(self):
        f=Fake((1,1));
        with self.assertRaises(m.PublishError):m.publish('registry.test','main-abc',['go-core'],f,lambda _:None)
        self.assertEqual(len(f.builds()),2)
    def test_missing_manifest_is_distinct_from_denied(self):
        self.assertIsNone(m.inspect_tag('x',lambda *a,**k:(1,'manifest unknown')))
        self.assertIsNone(m.inspect_tag('x',lambda *a,**k:(1,'ERROR: x: not found')))
        for error in ['permission denied','context deadline exceeded','unauthorized: manifest unknown',
                      'ERROR: y: not found', 'manifest unknown\nERROR: other failure']:
            with self.assertRaises(m.PublishError):m.inspect_tag('x',lambda *a,**k:(1,error))
    def test_inconclusive_inspection_prevents_retry(self):
        f=Fake((1,0),inspection=(1,'context deadline exceeded'))
        with self.assertRaises(m.PublishError):m.publish('registry.test','main-abc',['go-core'],f,lambda _:None)
        self.assertEqual(len(f.builds()),1)
    def test_permission_compile_and_disk_failures_are_not_retried(self):
        for x in ['permission denied','unauthorized','invalid_grant','no space left on device']:
            self.assertFalse(m.retryable(TRANSIENT+'\n'+x))
        self.assertFalse(m.retryable(TRANSIENT+'\n#14 ERROR: compiler failed'))
        self.assertFalse(m.retryable('ERROR: target shorts: compile failure'))
    def test_observed_push_timeout_is_retryable(self):self.assertTrue(m.retryable(TRANSIENT))
    def test_mixed_unknown_push_error_prevents_retry(self):
        self.assertFalse(m.retryable(TRANSIENT+'\n#22 ERROR: failed to push registry.test/other: unknown publishing problem'))
    def test_denied_other_target_prevents_retry(self):
        self.assertFalse(m.retryable(TRANSIENT+'\n#22 ERROR: failed to push registry.test/other: denied: requested access to the resource is denied'))
    def test_truncated_diagnostics_never_authorize_retry(self):
        script='import sys; print("permission denied"); print("x"*70000); print('+repr(TRANSIENT)+'); sys.exit(1)'
        code, output=m.command([sys.executable,'-c',script],timeout=2)
        self.assertEqual(code,1)
        self.assertLess(len(output),66000)
        self.assertIn(m.TRUNCATED,output)
        self.assertFalse(m.retryable(output))
    def test_mixed_missing_and_transport_error_is_inconclusive(self):
        with self.assertRaises(m.PublishError):
            m.inspect_tag('x',lambda *a,**k:(1,'manifest unknown\nTLS handshake timeout'))
    def test_wrong_digest_never_passes(self):
        with self.assertRaises(m.PublishError):m.publish('registry.test','main-abc',['go-core'],Fake(bad_metadata=True))
    def test_rejects_missing_and_mutable_release_tag(self):
        for tag in ['', 'latest', 'main abc']:
            with self.assertRaises(m.PublishError):m.publish('registry.test',tag,['go-core'],Fake())
    def test_rejects_plan_without_exact_tag(self):
        with self.assertRaises(m.PublishError):m.targets_from_plan({'target':{'shorts':{'tags':['registry.test/shorts:latest']}}},'registry.test','main-abc')
    def test_rejects_invalid_remote_digest(self):
        for value in ['{}','not json',json.dumps({'digest':'sha256:abc'})]:
            with self.assertRaises(m.PublishError):m.inspect_tag('x',lambda *a,**k:(0,value))
    def test_no_credentials_or_destructive_commands(self):
        f=Fake((1,0));m.publish('registry.test','main-abc',['go-core'],f,lambda _:None)
        for args,kwargs in f.calls:
            self.assertEqual(args[0],'docker');self.assertNotIn('login',args);self.assertNotIn('prune',args);self.assertNotIn('rm',args)
            self.assertLessEqual(kwargs['timeout'],3600)
    def test_batch_timeout_is_bounded(self):
        self.assertEqual(m.batch_timeout(None),3600);self.assertEqual(m.batch_timeout('7200'),7200)
        for value in ['', 'abc', '0', '60', '-1', '10801', '999999']:self.assertEqual(m.batch_timeout(value),3600)


class Registry:
    """A registry, a git checkout and a builder, as publish-images.py sees them."""
    def __init__(self, batches, trees=None, dirty=(), tags=None, carbon_copy=True, inspect_error=None, retag_fails=False):
        self.batches = batches
        self.trees = trees if trees is not None else {'services': '1' * 40, 'services/report-extractor': '2' * 40,
                                                       'scripts/take-writer': '3' * 40, 'content/news': '4' * 40}
        self.dirty = set(dirty)
        self.tags = dict(tags or {})          # ref -> digest
        self.carbon_copy = carbon_copy
        self.inspect_error = inspect_error    # (ref substring, (code, output))
        self.retag_fails = retag_fails
        self.calls = []
        self.built = []
        self.count = 0

    def plan(self, names):
        contexts = {'report-extractor': {'context': 'services/report-extractor', 'dockerfile': 'Dockerfile'},
                    'take-writer': {'context': 'scripts/take-writer', 'contexts': {'content': 'content/news'}}}
        return {'target': {name: {**contexts.get(name, {'context': 'services', 'dockerfile': 'images.Dockerfile', 'target': name}),
                                  'platforms': ['linux/amd64'],
                                  'tags': [f'registry.test/{name}:main-abc', f'registry.test/{name}:latest']}
                           for name in names}}

    def __call__(self, args, **kwargs):
        self.calls.append(args)
        if args[:2] == ['git', 'status']:
            return 0, ' M file\n' if args[-1] in self.dirty else ''
        if args[:2] == ['git', 'rev-parse']:
            tree = self.trees.get(args[-1].removeprefix('HEAD:'))
            return (0, tree + '\n') if tree else (1, '')
        if 'inspect' in args:
            ref = args[args.index('inspect') + 1]
            if self.inspect_error and self.inspect_error[0] in ref:
                return self.inspect_error[1]
            digest = self.tags.get(ref)
            return (0, json.dumps({'digest': digest})) if digest else (1, f'ERROR: {ref}: not found')
        if 'create' in args:
            if self.retag_fails:
                return 1, 'ERROR: denied'
            source = args[-1]
            digest = source.split('@')[1] if self.carbon_copy else 'sha256:' + 'f' * 64
            for i, a in enumerate(args):
                if a == '--tag':
                    self.tags[args[i + 1]] = digest
            return 0, ''
        selection = [a for a in args[args.index('--metadata-file') + 2:]] if '--push' in args else [args[-1]]
        names = [n for s in selection for n in self.batches.get(s, (s,))]
        if '--print' in args:
            return 0, json.dumps(self.plan(names))
        self.built.append(selection)
        metadata = {}
        for name in names:
            self.count += 1
            digest = 'sha256:' + f'{self.count:064x}'
            metadata[name] = {'containerimage.digest': digest}
            self.tags[f'registry.test/{name}:main-abc'] = digest
            self.tags[f'registry.test/{name}:latest'] = digest
        Path(args[args.index('--metadata-file') + 1]).write_text(json.dumps(metadata))
        return 0, 'build done'

    def src_tags(self, name):
        return sorted(ref.split(':')[-1] for ref in self.tags if ref.startswith(f'registry.test/{name}:src-'))


class ReuseTests(unittest.TestCase):
    BATCHES = {'go-core': ('shorts', 'chat-service'), 'python': ('report-extractor',), 'node-images': ('take-writer',)}

    def publish(self, registry, tag='main-abc', week='2026-W49'):
        with redirect_stdout(io.StringIO()) as out:
            m.publish('registry.test', tag, list(self.BATCHES), registry, lambda _: None, reuse=True, week=week)
        return out.getvalue()

    def second(self, first, **changes):
        """A later deploy against the registry the first one left behind."""
        later = Registry(self.BATCHES, tags={k: v for k, v in first.tags.items() if ':main-abc' not in k}, **changes)
        return later

    def test_reuse_is_off_unless_asked_for(self):
        r = Registry(self.BATCHES)
        m.publish('registry.test', 'main-abc', ['python'], r, lambda _: None)
        self.assertEqual(r.built, [['python']])
        self.assertFalse(any(a[0] == 'git' or 'create' in a for a in r.calls))
        self.assertEqual(r.src_tags('report-extractor'), [])

    def test_first_publication_builds_everything_and_records_each_fingerprint(self):
        r = Registry(self.BATCHES)
        out = self.publish(r)
        self.assertEqual(r.built, [['go-core'], ['python'], ['node-images']])
        for name in ('shorts', 'chat-service', 'report-extractor', 'take-writer'):
            (tag,) = r.src_tags(name)
            self.assertRegex(tag, r'^src-[0-9a-f]{32}$')
            self.assertEqual(r.tags[f'registry.test/{name}:{tag}'], r.tags[f'registry.test/{name}:main-abc'])
        self.assertIn('reuse=no reason=inputs-changed', out)

    def test_unchanged_inputs_build_nothing_and_point_the_release_tags_at_the_same_images(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first)
        out = self.publish(later, tag='main-abc')
        self.assertEqual(later.built, [])
        for name in ('shorts', 'chat-service', 'report-extractor', 'take-writer'):
            self.assertEqual(later.tags[f'registry.test/{name}:main-abc'], first.tags[f'registry.test/{name}:main-abc'])
            self.assertEqual(later.tags[f'registry.test/{name}:latest'], first.tags[f'registry.test/{name}:main-abc'])
        self.assertEqual(out.count('reuse=yes verified=true'), 4)
        self.assertIn('publication batch=python reused=1 built=0', out)

    def test_only_the_targets_whose_context_changed_are_built(self):
        first = Registry(self.BATCHES); self.publish(first)
        trees = {**first.trees, 'services/report-extractor': '9' * 40}
        later = self.second(first, trees=trees); self.publish(later)
        self.assertEqual(later.built, [['python']])
        self.assertEqual(len(later.src_tags('report-extractor')), 2)

    def test_a_named_context_is_an_input(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first, trees={**first.trees, 'content/news': '9' * 40}); self.publish(later)
        self.assertEqual(later.built, [['node-images']])

    def test_part_of_a_batch_is_built_by_target_name(self):
        first = Registry(self.BATCHES); self.publish(first)
        tags = {k: v for k, v in first.tags.items() if ':main-abc' not in k and 'chat-service:src-' not in k}
        later = Registry(self.BATCHES, tags=tags); self.publish(later)
        self.assertEqual(later.built, [['chat-service']])
        self.assertEqual(later.tags['registry.test/shorts:main-abc'], first.tags['registry.test/shorts:main-abc'])

    def test_a_new_week_rebuilds(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first); self.publish(later, week='2026-W50')
        self.assertEqual(later.built, [['go-core'], ['python'], ['node-images']])

    def test_a_changed_definition_rebuilds(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first)
        plan = later.plan
        later.plan = lambda names: {'target': {n: {**t, 'platforms': ['linux/arm64']} for n, t in plan(names)['target'].items()}}
        self.publish(later)
        self.assertEqual(later.built, [['go-core'], ['python'], ['node-images']])

    def test_a_context_with_untracked_or_modified_files_is_built(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first, dirty={'services'}); out = self.publish(later)
        self.assertEqual(later.built, [['go-core']])
        self.assertIn('target=shorts reuse=no reason=inputs-not-pinned', out)
        # Nothing is recorded for an image whose inputs were not pinned.
        self.assertEqual(later.src_tags('shorts'), first.src_tags('shorts'))

    def test_a_context_git_does_not_track_is_built(self):
        r = Registry(self.BATCHES, trees={'services': '1' * 40, 'scripts/take-writer': '3' * 40, 'content/news': '4' * 40})
        out = self.publish(r)
        self.assertIn('target=report-extractor reuse=no reason=inputs-not-pinned', out)
        self.assertEqual(r.src_tags('report-extractor'), [])

    def test_an_inconclusive_registry_answer_is_built_not_trusted(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first, inspect_error=('report-extractor:src-', (1, 'ERROR: DeadlineExceeded: context deadline exceeded')))
        out = self.publish(later)
        self.assertEqual(later.built, [['python']])
        self.assertIn('target=report-extractor reuse=no reason=registry-inconclusive', out)

    def test_a_retag_that_does_not_keep_the_digest_is_built(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first, carbon_copy=False); out = self.publish(later)
        self.assertEqual(later.built, [['go-core'], ['python'], ['node-images']])
        self.assertIn('reuse=no reason=retag-unverified', out)
        # The build's own verification then holds each release tag to its output.
        self.assertNotEqual(later.tags['registry.test/shorts:main-abc'], 'sha256:' + 'f' * 64)

    def test_a_refused_retag_is_built_and_an_unwritten_fingerprint_is_not_a_failure(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first)
        later.retag_fails = True
        out = self.publish(later)
        self.assertEqual(later.built, [['go-core'], ['python'], ['node-images']])
        self.assertIn('reuse=no reason=retag-unverified', out)
        self.assertIn('target=shorts reuse-tag=not-written', out)

    def test_reuse_needs_the_week(self):
        with self.assertRaises(m.PublishError):
            m.publish('registry.test', 'main-abc', ['python'], Registry(self.BATCHES), lambda _: None, reuse=True, week='')

    def test_fingerprint_ignores_tags_and_cache_settings(self):
        r = Registry(self.BATCHES)
        base = {'context': 'services', 'target': 'shorts', 'tags': ['a'], 'cache-from': [{'ref': 'x'}]}
        other = {'context': 'services', 'target': 'shorts', 'tags': ['b'], 'cache-to': [{'ref': 'y'}]}
        self.assertEqual(m.fingerprint(base, '2026-W49', r), m.fingerprint(other, '2026-W49', r))
        self.assertNotEqual(m.fingerprint(base, '2026-W49', r), m.fingerprint({**base, 'target': 'chat-service'}, '2026-W49', r))
        self.assertIsNone(m.fingerprint({'context': 'https://github.com/x/y.git'}, '2026-W49', r))
        self.assertIsNone(m.fingerprint({'context': 'services', 'contexts': {'base': 'docker-image://alpine'}}, '2026-W49', r))



DOCKERFILE = """# syntax=docker/dockerfile:1.7
ARG BINARIES=builder
FROM golang:1 AS builder
COPY . .
RUN ./build-binaries.sh /out
FROM ${BINARIES} AS binaries
FROM node:1 AS tools
FROM node:1 AS browser-base
RUN apt-get install -y \\
    # a comment inside a continued instruction
    chromium
FROM scratch AS api
COPY --from=binaries /out/api /api
FROM browser-base AS crawler
RUN --mount=type=bind,from=tools,source=/usr/bin/node,target=/n npx install
COPY --link --from=binaries /out/crawler /app/crawler
FROM python:3 AS ml
COPY ml/requirements.txt ./
RUN --mount=type=cache,target=/root/.cache pip install -r requirements.txt
COPY --from=binaries /out/ml ./ml
COPY ml/model.py .
"""


class NarrowInputTests(unittest.TestCase):
    def inputs(self, target, text=DOCKERFILE, binaries='prebuilt'):
        stages, defaults = m.dockerfile_stages(text)
        return m.stage_inputs(stages, target, {**defaults, 'BINARIES': binaries})

    def test_each_image_depends_on_its_own_binary_and_copied_files(self):
        self.assertEqual(self.inputs('api'), ({'api'}, set()))
        self.assertEqual(self.inputs('crawler'), ({'crawler'}, set()))
        self.assertEqual(self.inputs('ml'), ({'ml'}, {'ml/requirements.txt', 'ml/model.py'}))

    def test_without_prebuilt_binaries_nothing_is_narrowed(self):
        # The binaries then come from the builder stage, which copies the whole context.
        for target in ('api', 'crawler', 'ml', 'builder'):
            self.assertIsNone(self.inputs(target, binaries='builder'))

    def test_anything_not_fully_understood_is_refused(self):
        base = DOCKERFILE
        for label, text in {
            'ADD': base + 'FROM scratch AS x\nADD file /file\n',
            'wildcard': base + 'FROM scratch AS x\nCOPY conf/*.json /conf/\n',
            'whole context': base + 'FROM scratch AS x\nCOPY . /src\n',
            'variable in a path': base + 'FROM scratch AS x\nCOPY $NAME /x\n',
            'absolute source': base + 'FROM scratch AS x\nCOPY /etc/passwd /x\n',
            'parent directory': base + 'FROM scratch AS x\nCOPY ../secret /x\n',
            'context bind mount': base + 'FROM scratch AS x\nRUN --mount=type=bind,target=/src make\n',
            'bind mount with no type': base + 'FROM scratch AS x\nRUN --mount=target=/src make\n',
            'prebuilt bind mount': base + 'FROM scratch AS x\nRUN --mount=type=bind,from=binaries,target=/b ls\n',
            'binary outside /out': base + 'FROM scratch AS x\nCOPY --from=binaries /etc/x /x\n',
            'directory of binaries': base + 'FROM scratch AS x\nCOPY --from=binaries /out/ /bin/\n',
            'copy from the builder': base + 'FROM scratch AS x\nCOPY --from=builder /out/api /api\n',
            'based on the builder': base + 'FROM builder AS x\nCOPY --from=binaries /out/api /api\n',
            'based on the prebuilt context': base + 'FROM binaries AS x\n',
            'unknown build argument': base + 'FROM ${OTHER} AS x\nCOPY --from=binaries /out/api /api\n',
            'exec form': base + 'FROM scratch AS x\nCOPY ["a b", "/x"]\n',
            'ONBUILD': base + 'FROM scratch AS x\nONBUILD COPY a /a\n',
        }.items():
            parsed = m.dockerfile_stages(text)
            self.assertIsNotNone(parsed, label)
            self.assertIsNone(m.stage_inputs(parsed[0], 'x', {**parsed[1], 'BINARIES': 'prebuilt'}), label)
        self.assertIsNone(m.dockerfile_stages(base + 'FROM scratch AS x\nRUN <<EOT\necho\nEOT\n'), 'heredoc')
        self.assertIsNone(m.dockerfile_stages('COPY a /a\n'), 'instruction before FROM')
        self.assertIsNone(m.dockerfile_stages('FROM a AS x\nFROM b AS x\n'), 'duplicate stage')
        self.assertIsNone(self.inputs('missing'))

    def test_the_real_dockerfile_narrows_every_go_image(self):
        root = Path(__file__).resolve().parents[2]
        stages, defaults = m.dockerfile_stages((root / 'services' / 'images.Dockerfile').read_text())
        args = {**defaults, 'BINARIES': 'prebuilt'}
        want = {'shorted-jobs': 'shorted', 'shorted-jobs-browser': 'shorted', 'shorts': 'shorts-service',
                'chat-service': 'chat-service', 'house-price-collector': 'house-price-collector',
                'market-data': 'market-data', 'weekly-report-generator': 'weekly-report-generator',
                'market-data-sync': 'market-data-sync', 'asx-discovery': 'asx-discovery'}
        for target, binary in want.items():
            self.assertEqual(m.stage_inputs(stages, target, args), ({binary}, set()), target)
        self.assertEqual(m.stage_inputs(stages, 'enrichment-processor', args),
                         ({'enrichment-processor'},
                          {'enrichment-processor/requirements.txt', 'enrichment-processor/logo_processor.py'}))
        # Every binary the images copy is one build-binaries.sh writes.
        script = (root / 'services' / 'build-binaries.sh').read_text()
        for binary in set(want.values()) | {'enrichment-processor'}:
            self.assertRegex(script, r'-o "\$out/' + re.escape(binary) + r'"|for module in [a-z -]*\b' + re.escape(binary) + r'\b', binary)


class PrebuiltReuseTests(unittest.TestCase):
    """Fingerprints of images built from prebuilt binaries, against real files."""
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = Path(self.dir.name)
        (self.root / 'services' / 'ml').mkdir(parents=True)
        (self.root / 'services' / 'images.Dockerfile').write_text(DOCKERFILE)
        (self.root / '.go-prebuilt' / 'out').mkdir(parents=True)
        for name in ('api', 'crawler', 'ml'):
            (self.root / '.go-prebuilt' / 'out' / name).write_bytes(name.encode())
        self.cwd = Path.cwd()
        import os
        os.chdir(self.root)
        self.objects = {'services': 't1', 'services/images.Dockerfile': 'd1',
                        'services/ml/requirements.txt': 'r1', 'services/ml/model.py': 'm1'}
        self.dirty = set()

    def tearDown(self):
        import os
        os.chdir(self.cwd)
        self.dir.cleanup()

    def run_git(self, args, **kwargs):
        if args[:2] == ['git', 'status']:
            return 0, ' M x\n' if args[-1] in self.dirty else ''
        if args[:2] == ['git', 'rev-parse']:
            value = self.objects.get(args[-1].removeprefix('HEAD:'))
            return (0, (value * 40)[:40].replace('t', 'a').replace('d', 'b').replace('r', 'c').replace('m', 'e') + '\n') if value else (1, '')
        raise AssertionError(args)

    def tag(self, target, prebuilt=True):
        definition = {'context': 'services', 'dockerfile': 'images.Dockerfile', 'target': target,
                      'args': {'BINARIES': 'prebuilt' if prebuilt else 'builder'}, 'platforms': ['linux/amd64'],
                      'tags': ['x']}
        if prebuilt:
            definition['contexts'] = {'prebuilt': '.go-prebuilt'}
        return m.fingerprint(definition, '2026-W49', self.run_git)

    def all(self):
        return {t: self.tag(t) for t in ('api', 'crawler', 'ml')}

    def changed(self, before):
        after = self.all()
        self.assertTrue(all(after.values()))
        return {t for t in after if after[t] != before[t]}

    def test_a_changed_binary_changes_only_the_images_that_copy_it(self):
        before = self.all()
        self.assertTrue(all(before.values()))
        (self.root / '.go-prebuilt' / 'out' / 'crawler').write_bytes(b'new')
        self.assertEqual(self.changed(before), {'crawler'})

    def test_a_go_source_change_that_alters_no_binary_changes_nothing(self):
        before = self.all()
        self.objects['services'] = 't2'  # the context tree moved; no binary and no copied file did
        self.assertEqual(self.changed(before), set())

    def test_a_copied_file_changes_only_its_image(self):
        before = self.all()
        self.objects['services/ml/model.py'] = 'm2'
        self.assertEqual(self.changed(before), {'ml'})

    def test_the_dockerfile_changes_every_image(self):
        before = self.all()
        self.objects['services/images.Dockerfile'] = 'd2'
        self.assertEqual(self.changed(before), {'api', 'crawler', 'ml'})

    def test_dockerignore_is_an_input_when_present(self):
        before = self.all()
        (self.root / 'services' / '.dockerignore').write_text('x')
        self.objects['services/.dockerignore'] = 'r9'
        self.assertEqual(self.changed(before), {'api', 'crawler', 'ml'})

    def test_a_modified_copied_file_or_dockerfile_falls_back_and_a_dirty_context_is_not_pinned(self):
        self.dirty = {'services/ml/model.py'}
        self.assertIsNotNone(self.tag('ml'))   # falls back to the whole context tree
        self.assertIsNotNone(self.tag('api'))  # does not copy that file
        self.dirty = {'services/ml/model.py', 'services'}
        self.assertIsNone(self.tag('ml'))
        self.dirty = {'services/images.Dockerfile', 'services'}
        self.assertIsNone(self.tag('api'))

    def test_a_missing_binary_is_not_pinned(self):
        (self.root / '.go-prebuilt' / 'out' / 'api').unlink()
        self.objects['services'] = None
        self.assertIsNone(self.tag('api'))

    def test_an_unreadable_stage_falls_back_to_the_context_tree_and_every_binary(self):
        (self.root / 'services' / 'images.Dockerfile').write_text(DOCKERFILE + 'FROM scratch AS odd\nADD x /x\n')
        before = self.tag('odd')
        self.assertIsNotNone(before)
        (self.root / '.go-prebuilt' / 'out' / 'crawler').write_bytes(b'new')
        self.assertNotEqual(self.tag('odd'), before)
        again = self.tag('odd')
        self.objects['services'] = 't2'
        self.assertNotEqual(self.tag('odd'), again)

    def test_prebuilt_and_in_docker_builds_never_share_a_fingerprint(self):
        self.assertNotEqual(self.tag('api'), self.tag('api', prebuilt=False))



class InconclusiveAnswerTests(unittest.TestCase):
    TIMEOUT = (1, 'ERROR: DeadlineExceeded: context deadline exceeded')

    def flaky(self, failures):
        """A registry whose first `failures` inspections of each release tag time out."""
        r = Registry({'go-core': ('shorts', 'chat-service')})
        seen = {}

        def run(args, **kwargs):
            if 'inspect' in args:
                ref = args[args.index('inspect') + 1]
                seen[ref] = seen.get(ref, 0) + 1
                if ':main-abc' in ref and seen[ref] <= failures:
                    return self.TIMEOUT
            return Registry.__call__(r, args, **kwargs)
        return r, run, seen

    def test_a_published_batch_survives_two_inconclusive_verifications_per_target(self):
        r, run, seen = self.flaky(2)
        with redirect_stdout(io.StringIO()) as out:
            m.publish('registry.test', 'main-abc', ['go-core'], run, lambda _: None)
        self.assertEqual(out.getvalue().count('verified=true'), 2)
        self.assertEqual(seen['registry.test/shorts:main-abc'], 3)
        self.assertEqual(r.built, [['go-core']], 'nothing is rebuilt or pushed again')

    def test_a_registry_that_never_answers_still_fails_the_batch(self):
        r, run, seen = self.flaky(99)
        with redirect_stdout(io.StringIO()), self.assertRaises(m.PublishError):
            m.publish('registry.test', 'main-abc', ['go-core'], run, lambda _: None)
        self.assertEqual(seen['registry.test/shorts:main-abc'], 3, 'asked three times, then stops')

    def test_missing_and_mismatched_are_answers_and_are_not_asked_again(self):
        calls = []

        def missing(args, **kwargs):
            calls.append(args)
            return 1, 'ERROR: registry.test/x:t: not found'
        self.assertIsNone(m.inspect_tag_again('registry.test/x:t', missing, lambda _: None))
        self.assertEqual(len(calls), 1)
        r = Registry({'go-core': ('shorts',)})

        def wrong(args, **kwargs):
            if 'inspect' in args:
                calls.append(args)
                return 0, json.dumps({'digest': E})
            return Registry.__call__(r, args, **kwargs)
        del calls[:]
        with redirect_stdout(io.StringIO()), self.assertRaises(m.PublishError):
            m.publish('registry.test', 'main-abc', ['go-core'], wrong, lambda _: None)
        self.assertEqual(len(calls), 1, 'a tag on another digest is a mismatch, not a reason to ask again')


class RegistryTokenTests(unittest.TestCase):
    def setUp(self):
        import os
        self.os = os
        self.home = tempfile.TemporaryDirectory()
        self.saved = os.environ.get('DOCKER_CONFIG')
        os.environ['DOCKER_CONFIG'] = self.home.name
        os.mkdir(os.path.join(self.home.name, 'cli-plugins'))
        self.now = 0.0
        self.tokens = ['ya29.' + 'a' * 40, 'ya29.' + 'b' * 40]

    def tearDown(self):
        if self.saved is None:
            self.os.environ.pop('DOCKER_CONFIG', None)
        else:
            self.os.environ['DOCKER_CONFIG'] = self.saved
        self.home.cleanup()

    def token(self, fetch=None):
        return m.RegistryToken('registry.test', fetch or (lambda: self.tokens.pop(0) if self.tokens else None), lambda: self.now)

    def auth(self, env):
        import base64
        config = json.loads(Path(env['DOCKER_CONFIG'], 'config.json').read_text())
        self.assertEqual(list(config), ['auths'], 'no credential helper in the lookup config')
        return base64.b64decode(config['auths']['registry.test']['auth']).decode()

    def test_lookups_get_a_private_config_with_the_token_and_the_buildx_plugin(self):
        import stat
        t = self.token()
        with redirect_stdout(io.StringIO()) as out:
            env = t.environment()
        self.assertNotEqual(env['DOCKER_CONFIG'], self.home.name)
        self.assertEqual(self.auth(env), 'oauth2accesstoken:ya29.' + 'a' * 40)
        self.assertEqual(stat.S_IMODE(self.os.stat(env['DOCKER_CONFIG']).st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(self.os.stat(Path(env['DOCKER_CONFIG'], 'config.json')).st_mode), 0o600)
        self.assertEqual(self.os.path.realpath(Path(env['DOCKER_CONFIG'], 'cli-plugins')),
                         self.os.path.realpath(Path(self.home.name, 'cli-plugins')))
        self.assertEqual(out.getvalue(), '', 'the token is never printed')

    def test_the_token_is_reused_until_it_is_old_then_renewed(self):
        t = self.token()
        first = t.environment()
        self.now = m.TOKEN_RENEW_AFTER - 1
        self.assertEqual(self.auth(t.environment()), self.auth(first))
        self.assertEqual(len(self.tokens), 1)
        self.now = m.TOKEN_RENEW_AFTER + 1
        self.assertEqual(self.auth(t.environment()), 'oauth2accesstoken:ya29.' + 'b' * 40)

    def test_without_a_token_lookups_use_the_credential_helper(self):
        self.assertIsNone(self.token(lambda: None).environment())
        # A token that could not be renewed is not used past its time.
        t = self.token()
        self.assertIsNotNone(t.environment())
        self.tokens.clear()
        self.now = m.TOKEN_RENEW_AFTER + 1
        self.assertIsNone(t.environment())

    def test_only_the_lookup_commands_use_the_token(self):
        seen = []
        real_popen = m.subprocess.Popen

        class Recorder:
            def __init__(self, args, **kwargs):
                seen.append((args, kwargs.get('env')))
                self.inner = real_popen([sys.executable, '-c', 'pass'], stdout=kwargs['stdout'], stderr=kwargs['stderr'])
                self.pid = self.inner.pid

            def wait(self, timeout=None):
                return self.inner.wait(timeout)

        m.subprocess.Popen = Recorder
        m.REGISTRY_TOKEN = self.token()
        try:
            m.command(['docker', 'buildx', 'imagetools', 'inspect', 'registry.test/x:y'], timeout=20)
            m.command(['docker', 'buildx', 'bake', '--push', 'go-core'], timeout=20)
            m.command(['git', 'status'], timeout=20)
        finally:
            m.subprocess.Popen = real_popen
            m.REGISTRY_TOKEN = None
        self.assertIsNotNone(seen[0][1])
        self.assertNotEqual(seen[0][1]['DOCKER_CONFIG'], self.home.name)
        self.assertIsNone(seen[1][1], 'the build and push keep the credential helper')
        self.assertIsNone(seen[2][1])

    def test_only_a_well_formed_token_is_accepted(self):
        real = m.subprocess.run
        try:
            for stdout, code, want in (('ya29.' + 'a' * 40 + '\n', 0, True), ('', 0, False), ('ERROR: not logged in', 0, False),
                                       ('ya29.' + 'a' * 40, 1, False), ('short', 0, False)):
                m.subprocess.run = lambda *a, **k: type('Done', (), {'stdout': stdout, 'returncode': code})()
                self.assertEqual(m.gcloud_access_token() is not None, want, repr(stdout))
        finally:
            m.subprocess.run = real


class FakeResponse:
    def __init__(self, status, headers, body):
        self.status, self.headers, self.body = status, headers, body

    def getheader(self, name):
        return self.headers.get(name)

    def read(self, amount):
        return self.body[:amount]


class FakeRegistryAPI:
    """An in-memory registry speaking the manifest API, one object per connection factory."""

    def __init__(self):
        self.manifests, self.tags, self.requests = {}, {}, []
        self.fail_next = 0
        self.status_for = {}
        self.connections = 0

    def add(self, path, body, tag=None, media='application/vnd.oci.image.manifest.v1+json'):
        import hashlib
        digest = 'sha256:' + hashlib.sha256(body).hexdigest()
        self.manifests[(path, digest)] = (media, body)
        if tag:
            self.tags[(path, tag)] = digest
        return digest

    def connect(self):
        api = self
        api.connections += 1

        class Connection:
            def request(self, method, url, body=None, headers=None):
                if api.fail_next:
                    api.fail_next -= 1
                    raise ConnectionResetError('closed')
                api.requests.append((method, url, dict(headers or {})))
                self.answer = api.answer(method, url, body, headers or {})

            def getresponse(self):
                return self.answer

            def close(self):
                pass
        return Connection()

    def answer(self, method, url, body, headers):
        import hashlib
        if method in self.status_for:
            return FakeResponse(self.status_for[method], {}, b'')
        _, _, rest = url.partition('/v2/')
        path, _, reference = rest.partition('/manifests/')
        digest = reference if reference.startswith('sha256:') else self.tags.get((path, reference))
        if method == 'PUT':
            digest = 'sha256:' + hashlib.sha256(body).hexdigest()
            self.manifests[(path, digest)] = (headers['Content-Type'], body)
            self.tags[(path, reference)] = digest
            return FakeResponse(201, {'Docker-Content-Digest': digest}, b'')
        if (path, digest) not in self.manifests:
            return FakeResponse(404, {}, b'{"errors":[{"code":"MANIFEST_UNKNOWN"}]}')
        media, data = self.manifests[(path, digest)]
        return FakeResponse(200, {'Docker-Content-Digest': digest, 'Content-Type': media + '; charset=utf-8'},
                            b'' if method == 'HEAD' else data)


class RegistryHTTPTests(unittest.TestCase):
    HOST = 'registry.test'
    REPO = 'project/shorted/shorts'
    TOKEN = 'ya29.' + 'a' * 40

    def setUp(self):
        self.api = FakeRegistryAPI()
        self.http = m.RegistryHTTP(self.HOST, lambda: self.TOKEN, self.api.connect)
        self.digest = self.api.add(self.REPO, b'{"schemaVersion":2}', tag='src-' + 'a' * 32)

    def ref(self, tag):
        return f'{self.HOST}/{self.REPO}:{tag}'

    def test_a_lookup_is_one_head_request_with_the_token_and_every_manifest_type(self):
        self.assertEqual(self.http.digest(self.ref('src-' + 'a' * 32)), self.digest)
        (method, url, headers), = self.api.requests
        self.assertEqual((method, url), ('HEAD', f'/v2/{self.REPO}/manifests/src-' + 'a' * 32))
        self.assertEqual(headers['Authorization'], 'Bearer ' + self.TOKEN)
        for media in m.MANIFEST_TYPES:
            self.assertIn(media, headers['Accept'])

    def test_a_missing_tag_is_an_answer(self):
        self.assertIsNone(self.http.digest(self.ref('main-abc')))

    def test_any_other_status_is_not_an_answer(self):
        for status in (401, 403, 429, 500, 503):
            self.api.status_for = {'HEAD': status}
            with self.assertRaises(m.RegistryUnavailable) as raised:
                self.http.digest(self.ref('main-abc'))
            self.assertEqual(str(raised.exception), f'status-{status}')

    def test_a_reply_without_a_valid_digest_is_not_an_answer(self):
        self.api.answer = lambda *a: FakeResponse(200, {'Docker-Content-Digest': 'sha256:short'}, b'')
        with self.assertRaises(m.RegistryUnavailable):
            self.http.digest(self.ref('main-abc'))

    def test_a_retag_writes_the_same_bytes_and_type_under_each_tag(self):
        self.http.retag(f'{self.HOST}/{self.REPO}@{self.digest}', [self.ref('main-abc'), self.ref('main-abc-extra')])
        self.assertEqual(self.api.tags[(self.REPO, 'main-abc')], self.digest)
        self.assertEqual(self.api.tags[(self.REPO, 'main-abc-extra')], self.digest)
        self.assertEqual([r[0] for r in self.api.requests], ['GET', 'PUT', 'PUT'])
        self.assertEqual(self.api.requests[1][2]['Content-Type'], 'application/vnd.oci.image.manifest.v1+json')

    def test_a_manifest_whose_bytes_do_not_match_its_digest_is_never_written(self):
        media, _ = self.api.manifests[(self.REPO, self.digest)]
        self.api.manifests[(self.REPO, self.digest)] = (media, b'{"schemaVersion":2,"tampered":true}')
        with self.assertRaises(m.RegistryUnavailable) as raised:
            self.http.retag(f'{self.HOST}/{self.REPO}@{self.digest}', [self.ref('main-abc')])
        self.assertEqual(str(raised.exception), 'manifest-does-not-match-digest')
        self.assertEqual([r[0] for r in self.api.requests], ['GET'])
        self.assertNotIn((self.REPO, 'main-abc'), self.api.tags)

    def test_a_tag_the_registry_reports_on_another_digest_is_not_a_success(self):
        real = self.api.answer

        def answer(method, url, body, headers):
            if method == 'PUT':
                return FakeResponse(201, {'Docker-Content-Digest': 'sha256:' + 'e' * 64}, b'')
            return real(method, url, body, headers)
        self.api.answer = answer
        with self.assertRaises(m.RegistryUnavailable) as raised:
            self.http.retag(f'{self.HOST}/{self.REPO}@{self.digest}', [self.ref('main-abc')])
        self.assertEqual(str(raised.exception), 'tag-written-on-another-digest')

    def test_references_outside_this_registry_or_repository_are_left_to_imagetools(self):
        for ref in ('other.test/project/shorted/shorts:main-abc', f'{self.HOST}/{self.REPO}:bad tag',
                    f'{self.HOST}/../etc:main', f'{self.HOST}/{self.REPO}@sha256:short', f'{self.HOST}/{self.REPO}'):
            with self.assertRaises(m.RegistryUnavailable, msg=ref):
                self.http.digest(ref)
        self.assertEqual(self.api.requests, [])
        with self.assertRaises(m.RegistryUnavailable):
            self.http.retag(f'{self.HOST}/{self.REPO}@{self.digest}', [f'{self.HOST}/project/shorted/other:main-abc'])
        with self.assertRaises(m.RegistryUnavailable):
            self.http.retag(self.ref('main-abc'), [self.ref('main-def')])
        self.assertEqual(self.api.requests, [])

    def test_a_closed_connection_is_reopened_once_and_then_given_up(self):
        self.http.digest(self.ref('main-abc'))
        self.api.fail_next = 1
        self.assertEqual(self.http.digest(self.ref('src-' + 'a' * 32)), self.digest)
        self.assertEqual(self.api.connections, 2)
        self.api.fail_next = 2
        with self.assertRaises(m.RegistryUnavailable) as raised:
            self.http.digest(self.ref('main-abc'))
        self.assertEqual(str(raised.exception), 'network')

    def test_without_a_token_nothing_is_sent(self):
        http = m.RegistryHTTP(self.HOST, lambda: None, self.api.connect)
        with self.assertRaises(m.RegistryUnavailable):
            http.digest(self.ref('main-abc'))
        self.assertEqual(self.api.requests, [])

    def test_an_unusable_answer_falls_back_to_imagetools_and_never_prints_the_token(self):
        self.api.status_for = {'HEAD': 503, 'GET': 503}
        r = Registry({'go-core': ('shorts',)})
        ref = 'registry.test/shorts:main-abc'
        r.tags[ref] = D
        with redirect_stdout(io.StringIO()) as out:
            self.assertEqual(m.inspect_tag(ref, r, http=self.http), D)
            self.assertTrue(m.retag('registry.test/shorts@' + D, ['registry.test/shorts:main-def'], r, http=self.http))
        self.assertEqual(r.tags['registry.test/shorts:main-def'], D)
        self.assertEqual(out.getvalue().splitlines(), [
            'publication registry-http fallback=1 reason=status-503',
            'publication registry-http fallback=2 reason=status-503'])
        self.assertNotIn(self.TOKEN, out.getvalue())

    def test_after_three_unusable_answers_the_run_stops_asking_over_http(self):
        self.assertTrue(self.http.usable)
        with redirect_stdout(io.StringIO()):
            for _ in range(m.HTTP_GIVE_UP_AFTER):
                self.http.fell_back('network')
        self.assertFalse(self.http.usable)
        saved, m.REGISTRY_HTTP = m.REGISTRY_HTTP, self.http
        try:
            self.assertIsNone(m.registry_http(m.command))
        finally:
            m.REGISTRY_HTTP = saved

    def test_real_calls_go_over_http_when_it_is_enabled(self):
        # The production wiring: no runner given, so the default one.
        saved, m.REGISTRY_HTTP = m.REGISTRY_HTTP, self.http
        try:
            release = self.ref('main-abc')
            self.assertIsNone(m.inspect_tag(release))
            self.assertTrue(m.retag(f'{self.HOST}/{self.REPO}@{self.digest}', [release]))
            self.assertEqual(m.inspect_tag_again(release), self.digest)
        finally:
            m.REGISTRY_HTTP = saved
        self.assertEqual([r[0] for r in self.api.requests], ['HEAD', 'GET', 'PUT', 'HEAD'])

    def test_a_refused_read_or_write_in_a_retag_is_not_a_success(self):
        source = f'{self.HOST}/{self.REPO}@{self.digest}'
        for method in ('GET', 'PUT'):
            for status in (401, 403, 404, 500):
                self.api.status_for = {method: status}
                with self.assertRaises(m.RegistryUnavailable) as raised:
                    self.http.retag(source, [self.ref('main-abc')])
                self.assertEqual(str(raised.exception), f'status-{status}')
        self.assertNotIn((self.REPO, 'main-abc'), self.api.tags)

    def test_a_write_the_registry_does_not_confirm_with_a_digest_is_not_a_success(self):
        real = self.api.answer
        self.api.answer = lambda method, *rest: FakeResponse(201, {}, b'') if method == 'PUT' else real(method, *rest)
        with self.assertRaises(m.RegistryUnavailable):
            self.http.retag(f'{self.HOST}/{self.REPO}@{self.digest}', [self.ref('main-abc')])

    def test_a_manifest_of_an_unknown_type_is_never_written(self):
        digest = self.api.add(self.REPO, b'{"other":1}', media='application/json')
        with self.assertRaises(m.RegistryUnavailable):
            self.http.retag(f'{self.HOST}/{self.REPO}@{digest}', [self.ref('main-abc')])
        self.assertEqual([r[0] for r in self.api.requests], ['GET'])

    def test_a_retag_that_fails_after_its_first_tag_is_written_again_by_imagetools(self):
        real, puts = self.api.answer, []

        def answer(method, url, body, headers):
            if method == 'PUT':
                puts.append(url)
                if len(puts) == 2:
                    return FakeResponse(503, {}, b'')
            return real(method, url, body, headers)
        self.api.answer = answer
        r = Registry({'go-core': ('shorts',)})
        tags = ['registry.test/shorts:main-abc', 'registry.test/shorts:main-abc-extra']
        http = m.RegistryHTTP('registry.test', lambda: self.TOKEN, self.api.connect)
        digest = self.api.add('shorts', b'{"schemaVersion":2}')
        with redirect_stdout(io.StringIO()) as out:
            self.assertTrue(m.retag('registry.test/shorts@' + digest, tags, r, http=http))
        self.assertEqual(len(puts), 2)
        self.assertEqual(out.getvalue().strip(), 'publication registry-http fallback=1 reason=status-503')
        for tag in tags:
            self.assertEqual(r.tags[tag], digest, 'imagetools wrote every tag, the first one included')

    def test_connections_are_kept_between_calls_and_shared_by_later_workers(self):
        import threading
        for _ in range(3):
            workers = [threading.Thread(target=self.http.digest, args=(self.ref('main-abc'),)) for _ in range(4)]
            for worker in workers:
                worker.start()
            for worker in workers:
                worker.join()
        self.assertLessEqual(self.api.connections, 4, 'three rounds of four workers open at most four connections')
        self.assertEqual(self.http.calls, 12)

    def test_a_caller_with_its_own_runner_never_reaches_the_registry_api(self):
        saved, m.REGISTRY_HTTP = m.REGISTRY_HTTP, self.http
        try:
            self.assertIs(m.registry_http(m.command), self.http)
            self.assertIsNone(m.registry_http(lambda *a, **k: (0, '')))
        finally:
            m.REGISTRY_HTTP = saved

    def test_reuse_over_http_points_the_release_tag_at_the_published_image(self):
        # inspect_tag and retag with the HTTP path, end to end against the fake API.
        release = self.ref('main-abc')
        self.assertIsNone(m.inspect_tag(release, None, http=self.http))
        found = m.inspect_tag(self.ref('src-' + 'a' * 32), None, http=self.http)
        self.assertTrue(m.retag(f'{self.HOST}/{self.REPO}@{found}', [release], None, http=self.http))
        self.assertEqual(m.inspect_tag(release, None, http=self.http), self.digest)


class RegistryHTTPOverRealSocketsTests(unittest.TestCase):
    """RegistryHTTP with the real http.client against a local HTTP/1.1 server."""
    REPO = 'project/shorted/shorts'

    def setUp(self):
        import hashlib
        import http.client
        import http.server
        import threading
        body = b'{"schemaVersion":2}'
        self.digest = 'sha256:' + hashlib.sha256(body).hexdigest()
        store = self.store = {'manifests': {self.digest: body}, 'tags': {'src-' + 'a' * 32: self.digest},
                              'connections': 0, 'big': b' ' * (m.MAX_MANIFEST_BYTES + 10)}
        media = 'application/vnd.oci.image.manifest.v1+json'

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def setup(self):
                store['connections'] += 1
                super().setup()

            def log_message(self, *args):
                pass

            def reply(self, status, digest=None, body=b'', head=False):
                self.send_response(status)
                if digest:
                    self.send_header('Docker-Content-Digest', digest)
                self.send_header('Content-Type', media + '; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                if not head:
                    self.wfile.write(body)

            def find(self):
                reference = self.path.rsplit('/manifests/', 1)[1]
                if reference == 'sha256:' + 'f' * 64:
                    return 'sha256:' + 'f' * 64, store['big']
                digest = reference if reference.startswith('sha256:') else store['tags'].get(reference)
                return digest, store['manifests'].get(digest)

            def do_HEAD(self):
                digest, body = self.find()
                self.reply(404, head=True) if body is None else self.reply(200, digest, body, head=True)

            def do_GET(self):
                digest, body = self.find()
                self.reply(404, body=b'{"errors":[]}') if body is None else self.reply(200, digest, body)

            def do_PUT(self):
                data = self.rfile.read(int(self.headers['Content-Length']))
                digest = 'sha256:' + hashlib.sha256(data).hexdigest()
                store['manifests'][digest] = data
                store['tags'][self.path.rsplit('/manifests/', 1)[1]] = digest
                self.reply(201, digest)

        self.server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.host = f'127.0.0.1:{self.server.server_address[1]}'
        self.http = m.RegistryHTTP(self.host, lambda: 'ya29.' + 'a' * 40,
                                   lambda: http.client.HTTPConnection(self.host, timeout=5))

    def tearDown(self):
        for connection in self.http.idle:
            connection.close()
        self.server.shutdown()
        self.server.server_close()

    def ref(self, tag):
        return f'{self.host}/{self.REPO}:{tag}'

    def test_lookup_missing_and_retag_share_one_connection(self):
        self.assertIsNone(self.http.digest(self.ref('main-abc')))
        self.assertEqual(self.http.digest(self.ref('src-' + 'a' * 32)), self.digest)
        self.http.retag(f'{self.host}/{self.REPO}@{self.digest}', [self.ref('main-abc'), self.ref('main-abc-extra')])
        self.assertEqual(self.http.digest(self.ref('main-abc')), self.digest)
        self.assertEqual(self.http.digest(self.ref('main-abc-extra')), self.digest)
        self.assertEqual(self.store['connections'], 1)

    def test_an_oversized_manifest_is_asked_for_once_and_the_next_call_still_works(self):
        with self.assertRaises(m.RegistryUnavailable) as raised:
            self.http.retag(f'{self.host}/{self.REPO}@sha256:' + 'f' * 64, [self.ref('main-abc')])
        self.assertEqual(str(raised.exception), 'oversized-manifest')
        self.assertEqual(self.http.calls, 1)
        self.assertNotIn('main-abc', self.store['tags'])
        self.assertEqual(self.http.digest(self.ref('src-' + 'a' * 32)), self.digest)


class ReuseTimingTests(unittest.TestCase):
    def test_each_target_reports_where_its_reuse_time_went(self):
        batches = {'python': ('report-extractor',)}
        first = Registry(batches)
        with redirect_stdout(io.StringIO()):
            m.publish('registry.test', 'main-abc', ['python'], first, lambda _: None, reuse=True, week='2026-W49')
        later = Registry(batches, tags={k: v for k, v in first.tags.items() if ':main-abc' not in k}, trees=first.trees)
        with redirect_stdout(io.StringIO()) as out:
            m.publish('registry.test', 'main-abc', ['python'], later, lambda _: None, reuse=True, week='2026-W49')
        lines = out.getvalue().splitlines()
        self.assertIn('publication target=report-extractor reuse=yes verified=true', lines)
        timing = [line for line in lines if line.startswith('publication target=report-extractor timing ')]
        self.assertEqual(len(timing), 1)
        self.assertRegex(timing[0], r'timing fingerprint=\d+\.\ds lookup=\d+\.\ds retag=\d+\.\ds confirm=\d+\.\ds$')


class PublishedDigestTests(unittest.TestCase):
    BATCHES = ReuseTests.BATCHES

    def test_every_published_image_is_reported_with_the_digest_under_its_release_tag(self):
        first = Registry(self.BATCHES)
        with redirect_stdout(io.StringIO()):
            built = m.publish('registry.test', 'main-abc', list(self.BATCHES), first, lambda _: None, reuse=True, week='2026-W49')
        self.assertEqual(set(built), {'shorts', 'chat-service', 'report-extractor', 'take-writer'})
        for name, digest in built.items():
            self.assertEqual(first.tags[f'registry.test/{name}:main-abc'], digest)
        # A later deploy that changes one context reports the reused digests
        # and the rebuilt one alike.
        later = Registry(self.BATCHES, tags={k: v for k, v in first.tags.items() if ':main-abc' not in k},
                         trees={**first.trees, 'services/report-extractor': '9' * 40})
        with redirect_stdout(io.StringIO()):
            again = m.publish('registry.test', 'main-abc', list(self.BATCHES), later, lambda _: None, reuse=True, week='2026-W49')
        self.assertEqual(set(again), set(built))
        for name in ('shorts', 'chat-service', 'take-writer'):
            self.assertEqual(again[name], built[name])
        self.assertNotEqual(again['report-extractor'], built['report-extractor'])
        for name, digest in again.items():
            self.assertEqual(later.tags[f'registry.test/{name}:main-abc'], digest)

    def test_digests_are_reported_without_reuse_too(self):
        r = Registry(self.BATCHES)
        with redirect_stdout(io.StringIO()):
            built = m.publish('registry.test', 'main-abc', ['python'], r, lambda _: None)
        self.assertEqual(built, {'report-extractor': r.tags['registry.test/report-extractor:main-abc']})


class ParallelRegistryTests(unittest.TestCase):
    def test_targets_are_asked_together_and_reported_in_order(self):
        import threading
        names = ['a', 'b', 'c', 'd']
        together = threading.Barrier(len(names), timeout=5)

        def work(name):
            together.wait()  # passes only if all four are in flight at once
            return [f'line {name}'], name.upper()

        with redirect_stdout(io.StringIO()) as out:
            results = m.for_each_target(names, work)
        self.assertEqual(results, {'a': 'A', 'b': 'B', 'c': 'C', 'd': 'D'})
        self.assertEqual(out.getvalue().split('\n')[:-1], ['line a', 'line b', 'line c', 'line d'])

    def test_one_targets_failure_is_raised_after_the_lines_before_it(self):
        def work(name):
            if name == 'b':
                raise m.PublishError('b: remote tag does not match this bake output.')
            return [f'line {name}'], None

        with redirect_stdout(io.StringIO()) as out, self.assertRaises(m.PublishError):
            m.for_each_target(['a', 'b', 'c'], work)
        self.assertEqual(out.getvalue(), 'line a\n')

    def test_a_mismatched_digest_on_any_target_still_fails_the_batch(self):
        batches = {'go-core': ('shorts', 'chat-service', 'market-data')}
        r = Registry(batches)
        original = r.__call__

        def tampered(args, **kwargs):
            if 'inspect' in args and 'chat-service:main-abc' in args[args.index('inspect') + 1]:
                return 0, json.dumps({'digest': E})
            return Registry.__call__(r, args, **kwargs)

        with redirect_stdout(io.StringIO()), self.assertRaises(m.PublishError):
            m.publish('registry.test', 'main-abc', ['go-core'], tampered, lambda _: None)


if __name__ == '__main__':unittest.main()
