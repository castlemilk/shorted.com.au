#!/usr/bin/env python3
"""Prune old images from an Artifact Registry Docker repository.

Multi-arch builds push an image index whose manifests (one per platform, plus
buildx attestations) are listed as separate versions. Ranking every version
by age and deleting the oldest tried to delete children of indexes that were
still kept, and the registry refused every one ("manifest is referenced by
parent manifests"): nothing was pruned for weeks.

So the images are ranked at the top level only: versions no index refers to
(an index, or a single-platform image). The newest KEEP of those stay. Each
older one goes, and then its children, which nothing else refers to by then.
An image a live Cloud Run service or job uses, by digest or by tag, is never
deleted, and neither are its children.

Usage: prune-artifact-registry.py REGISTRY IN_USE_FILE
Env: KEEP_COUNT (default 20), DRY_RUN ("true" lists without deleting),
     MAX_CONSECUTIVE_FAILURES (default 5), MAX_PARALLEL_PACKAGES (default 6),
     MAX_RUN_SECONDS (default 1080; 0 or less = no limit).
Packages are pruned side by side, each in its own order, and each package's
lines are printed together when it finishes. A delete takes about 7 seconds,
so one at a time a backlog of 1,075 manifests did not fit the job's 30
minutes: the run of 2026-12-05 removed 193 and was killed without a total.
Past MAX_RUN_SECONDS no new image is started; the run ends cleanly and says
how many images it left for the next one.
Each gcloud call has a 60-second timeout. A delete gcloud reports as denied
counts as done only when the registry no longer lists the digest; one still
listed, or a delete that timed out, stops the run for operator review.
"""

import concurrent.futures
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

GCLOUD_TIMEOUT_SECONDS = 60
# Waits before asking the listing again after a denied delete, in seconds.
DENIED_RECHECK_WAITS = (5, 15)


class CleanupStopped(RuntimeError):
    pass


INDEX_TYPES = {
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
}
ACCEPT = ", ".join(
    sorted(INDEX_TYPES)
    + [
        "application/vnd.oci.image.manifest.v1+json",
        "application/vnd.docker.distribution.manifest.v2+json",
    ]
)


def gcloud(*args):
    out = subprocess.run(
        ["gcloud", *args], check=True, capture_output=True, text=True,
        timeout=GCLOUD_TIMEOUT_SECONDS,
    )
    return out.stdout


def manifest(pkg, digest, token):
    """The manifest's media type and, for an index, its children's digests."""
    host, path = pkg.split("/", 1)
    req = urllib.request.Request(
        f"https://{host}/v2/{path}/manifests/{digest}",
        headers={"Authorization": f"Bearer {token}", "Accept": ACCEPT},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        body = json.load(resp)
        media = body.get("mediaType") or resp.headers.get("Content-Type", "")
    children = [m["digest"] for m in body.get("manifests", [])] if media in INDEX_TYPES else []
    return media, children


def tags_of(v):
    tags = v.get("tags") or []
    if isinstance(tags, str):
        tags = [t for t in tags.split(",") if t]
    return [t.rsplit("/", 1)[-1] for t in tags]


class Pruner:
    def __init__(self, keep, dry_run, max_failures, in_use):
        self.keep, self.dry_run, self.max_failures = keep, dry_run, max_failures
        self.in_use = in_use
        self.deleted = self.failed = self.consecutive = self.denied_confirmed = 0
        self.left = 0  # images not started because the time ran out
        self.deadline = None  # time.monotonic() value, or None for no limit
        self.lock = threading.Lock()  # guards the counters above
        self.stop = threading.Event()  # one package stopped the run for review
        self.stopped_because = None
        self.denial_shown = False
        self.local = threading.local()

    def say(self, text):
        """A line of the current package's report, printed when it finishes."""
        lines = getattr(self.local, "lines", None)
        if lines is None:
            print(text, flush=True)
        else:
            lines.append(text)

    def count(self, **changes):
        with self.lock:
            for name, by in changes.items():
                setattr(self, name, 0 if by is None else getattr(self, name) + by)
            return self.consecutive

    def out_of_time(self):
        return self.deadline is not None and time.monotonic() >= self.deadline

    def protected(self, pkg, digest, tags):
        return f"{pkg}@{digest}" in self.in_use or any(f"{pkg}:{t}" in self.in_use for t in tags)

    def listed(self, pkg, digest):
        """True/False: whether the registry still lists the digest. None: unknown."""
        try:
            versions = json.loads(gcloud("artifacts", "docker", "images", "list", pkg, "--format=json"))
            return any(v["version"] == digest for v in versions)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError, KeyError):
            return None

    def reconcile_delete(self, pkg, digest, reason):
        self.count(failed=1)
        image = f"{pkg}@{digest}"
        # Still listed is not an answer either: the delete may be in progress.
        outcome = "digest is no longer listed" if self.listed(pkg, digest) is False else "outcome remains unconfirmed"
        raise CleanupStopped(f"{reason} for {image}; {outcome}. Review before rerunning cleanup.")

    def denied_but_gone(self, pkg, digest):
        """A denied delete whose digest the registry no longer lists did delete.

        gcloud starts the delete, then waits on its operation. The cleanup
        identity may start the delete yet be refused the wait, so gcloud
        exits with PERMISSION_DENIED after the registry has removed the
        image. On 2026-12-04 that stopped the run at its 27th delete, in the
        second of 20 packages, and the rest of the repository was not pruned.
        Read-only: the listing is asked up to three times, because the
        operation may still be finishing."""
        for wait in (0, *DENIED_RECHECK_WAITS):
            if wait:
                time.sleep(wait)
            if self.listed(pkg, digest) is False:
                return True
        return False

    def delete(self, pkg, digest):
        if self.dry_run:
            self.say(f"  would delete {digest}")
            return True
        try:
            gcloud("artifacts", "docker", "images", "delete", f"{pkg}@{digest}", "--quiet", "--delete-tags")
        except subprocess.TimeoutExpired:
            self.reconcile_delete(pkg, digest, f"gcloud delete exceeded {GCLOUD_TIMEOUT_SECONDS:g}s")
        except subprocess.CalledProcessError as e:
            if "PERMISSION_DENIED" in (e.stderr or "").upper():
                with self.lock:
                    first, self.denial_shown = not self.denial_shown, True
                if first:
                    # What gcloud itself said, once: the cause of the refusal
                    # was inferred, never read, before this line existed.
                    said = (e.stderr or "").strip().splitlines()[-1:] or ["(no output)"]
                    self.say(f"  first refusal, in gcloud's words: {said[0][:300]}")
                if self.denied_but_gone(pkg, digest):
                    self.count(deleted=1, denied_confirmed=1, consecutive=None)
                    self.say(f"  deleted {digest} (gcloud was refused the wait; the registry no longer lists it)")
                    return True
                # Still listed, or the listing failed: a real refusal or an
                # unknown outcome. Stop for review, as before.
                self.reconcile_delete(pkg, digest, "gcloud delete returned PERMISSION_DENIED")
            consecutive = self.count(failed=1, consecutive=1)
            last = (e.stderr or "").strip().splitlines()[-1:] or ["(no output)"]
            self.say(f"  Failed to delete {digest}: {last[0]}")
            if consecutive >= self.max_failures:
                raise CleanupStopped(f"{consecutive} consecutive deletes failed. Last error: {last[0]}")
            return False
        self.count(deleted=1, consecutive=None)
        return True

    def prune(self, pkg, token):
        name = pkg.rsplit("/", 1)[-1]
        self.say(f"\n--- {name} ---")
        versions = json.loads(gcloud("artifacts", "docker", "images", "list", pkg, "--include-tags", "--format=json"))
        by_digest = {v["version"]: v for v in versions}
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            facts = dict(zip(by_digest, pool.map(lambda d: manifest(pkg, d, token), by_digest)))
        children = {c for _, kids in facts.values() for c in kids}
        top = sorted(
            (v for d, v in by_digest.items() if d not in children),
            key=lambda v: v.get("updateTime") or v.get("createTime") or "",
            reverse=True,
        )
        old = top[self.keep :]
        self.say(f"  {len(by_digest)} manifests, {len(top)} images; {len(old)} older than the newest {self.keep}")
        removed = 0
        for at, v in enumerate(old):
            digest, tags = v["version"], tags_of(v)
            kids = facts[digest][1]
            if self.protected(pkg, digest, tags) or any(self.protected(pkg, k, tags_of(by_digest.get(k, {}))) for k in kids):
                self.say(f"  PROTECTED {digest} — referenced by a live Cloud Run resource")
                continue
            # Checked between images, never between an index and its
            # children: an image is removed whole or not started.
            if self.stop.is_set():
                self.say("  not continued: another package stopped the run")
                return
            if not self.dry_run and self.out_of_time():
                rest = len(old) - at
                self.count(left=rest)
                self.say(f"  out of time: {rest} older images left for the next run")
                return
            if not self.delete(pkg, digest):
                continue
            removed += 1
            # The index is gone; its children are referenced by nothing kept
            # unless another index shares them (rebuilds of the same layers).
            still = {c for d, (_, ks) in facts.items() if d != digest and d in by_digest for c in ks}
            for kid in kids:
                if kid in by_digest and kid not in still:
                    removed += bool(self.delete(pkg, kid))
            by_digest.pop(digest, None)
        if removed and not self.dry_run:
            self.say(f"  deleted {removed} manifests")

    def prune_reported(self, pkg, token):
        """prune(), with the package's lines printed as one block at the end.

        Returns nothing. A package that cannot be listed is counted as a
        failure and the others go on; a CleanupStopped, or a gcloud call that
        timed out, stops every package before its next image."""
        self.local.lines = []
        try:
            self.prune(pkg, token)
        except (subprocess.CalledProcessError, urllib.error.URLError) as e:
            self.count(failed=1)
            self.say(f"::warning::could not prune {pkg}: {e}")
        except (CleanupStopped, subprocess.TimeoutExpired) as e:
            with self.lock:
                if self.stopped_because is None:
                    self.stopped_because = str(e)
            self.stop.set()
        finally:
            lines, self.local.lines = self.local.lines, None
            with self.lock:
                print("\n".join(lines), flush=True)


def run_cleanup():
    registry, in_use_file = sys.argv[1], sys.argv[2]
    keep = int(os.environ.get("KEEP_COUNT", "20"))
    dry_run = os.environ.get("DRY_RUN", "false") == "true"
    max_failures = int(os.environ.get("MAX_CONSECUTIVE_FAILURES", "5"))
    with open(in_use_file) as f:
        in_use = {line.strip() for line in f if line.strip()}
    parallel = max(1, int(os.environ.get("MAX_PARALLEL_PACKAGES", "6")))
    budget = float(os.environ.get("MAX_RUN_SECONDS", "1080"))
    token = gcloud("auth", "print-access-token").strip()
    pruner = Pruner(keep, dry_run, max_failures, in_use)
    if budget > 0:
        pruner.deadline = time.monotonic() + budget
    packages = sorted({p["package"] for p in json.loads(gcloud("artifacts", "docker", "images", "list", registry, "--format=json"))})
    with concurrent.futures.ThreadPoolExecutor(max_workers=parallel) as pool:
        # list() so that an unexpected error in one package is raised here.
        list(pool.map(lambda pkg: pruner.prune_reported(pkg, token), packages))
    if pruner.stop.is_set():
        print(f"::error::{pruner.stopped_because}")
        print(f"Cleanup stopped: deleted {pruner.deleted} manifests, {pruner.failed} failed or unconfirmed")
        return 1
    if pruner.failed:
        print(f"::error::Cleanup incomplete: deleted {pruner.deleted} manifests, {pruner.failed} failed")
        return 1
    if pruner.denied_confirmed:
        print(f"::notice::{pruner.denied_confirmed} deletes were confirmed from the listing after gcloud was refused the wait on its operation.")
    if pruner.left:
        print(f"::notice::Stopped at the {budget:g}-second limit: deleted {pruner.deleted} manifests, {pruner.left} older images left for the next run.")
        print(f"\n=== Cleanup paused: deleted {pruner.deleted} manifests, 0 failed, {pruner.left} images left ===")
        return 0
    print(f"\n=== Cleanup complete: deleted {pruner.deleted} manifests, 0 failed ===")
    return 0


def main():
    try:
        exit_code = run_cleanup()
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
        print(f"::error::Cleanup stopped: {e}")
        exit_code = 1
    if exit_code:
        sys.exit(exit_code)


if __name__ == "__main__":
    main()
