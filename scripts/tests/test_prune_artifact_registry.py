import contextlib
import importlib.util
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "prune-artifact-registry.py"
SPEC = importlib.util.spec_from_file_location("pruner", SCRIPT)
pruner = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pruner)

REGISTRY = "registry.example/project/repo"
PACKAGE = REGISTRY + "/package"


class CleanupTest(unittest.TestCase):
    def run_cleanup(self, scenario, dry_run=False, env=None):
        with tempfile.TemporaryDirectory() as directory:
            directory = Path(directory)
            in_use = directory / "in-use"
            in_use.write_text(f"{PACKAGE}@protected\n{PACKAGE}:live-child\n")
            calls = directory / "calls"
            gcloud = directory / "gcloud"
            gcloud.write_text(
                """#!/bin/sh
printf '%s\\n' "$*" >> "$CALLS"
if [ "$1" = auth ]; then
    echo fixture-token
elif [ "$4" = delete ]; then
    case "$SCENARIO" in
        blocked) echo "ERROR: PERMISSION_DENIED: waiting for operations/123" >&2; : > "$CALLS.gone.${5##*@}"; exit 1 ;;
        refused) echo "ERROR: PERMISSION_DENIED: artifactregistry.versions.delete" >&2; exit 1 ;;
        stalled) exec sleep 10 ;;
        failed) echo "request failed" >&2; exit 1 ;;
    esac
elif [ "$5" = "registry.example/project/repo/package" ]; then
    printf '[{"version":"protected","updateTime":"5"},
        {"version":"protected-child","tags":["unused-tag"]},
        {"version":"tagged-parent","updateTime":"4"},
        {"version":"tagged-child","tags":["live-child"]}'
    for version in old-child older old; do
        [ -f "$CALLS.gone.$version" ] && continue
        case "$version" in
            old) printf ',{"version":"old","updateTime":"3"}' ;;
            older) printf ',{"version":"older","updateTime":"2"}' ;;
            *) printf ',{"version":"%s"}' "$version" ;;
        esac
    done
    printf ']\\n'
else
    printf '[{"package":"%s/package"}]\\n' "$5"
fi
"""
            )
            gcloud.chmod(0o755)
            output = io.StringIO()
            children = {
                "protected": ["protected-child"],
                "tagged-parent": ["tagged-child"],
                "old": ["old-child"],
            }
            with (
                patch.dict(os.environ, {
                    "PATH": f"{directory}{os.pathsep}{os.environ['PATH']}",
                    "SCENARIO": scenario,
                    "CALLS": str(calls),
                    "KEEP_COUNT": "0",
                    "DRY_RUN": str(dry_run).lower(),
                    **(env or {}),
                }),
                patch.object(sys, "argv", [str(SCRIPT), REGISTRY, str(in_use)]),
                patch.object(pruner, "GCLOUD_TIMEOUT_SECONDS", 0.5),
                patch.object(pruner, "DENIED_RECHECK_WAITS", (0.01, 0.01)),
                patch.object(pruner, "manifest", side_effect=lambda _, digest, __: ("", children.get(digest, []))),
                contextlib.redirect_stdout(output),
            ):
                try:
                    pruner.main()
                    exit_code = 0
                except SystemExit as exc:
                    exit_code = exc.code
            commands = calls.read_text().splitlines()
            deletes = [cmd.split()[4].rsplit("@", 1)[1] for cmd in commands if "images delete " in cmd]
            return exit_code, output.getvalue(), deletes

    def test_a_denied_delete_the_registry_no_longer_lists_is_a_delete(self):
        code, output, deletes = self.run_cleanup("blocked")
        self.assertEqual(0, code)
        self.assertEqual(["old", "old-child", "older"], deletes, "the run goes on to the rest")
        self.assertEqual(3, output.count("the registry no longer lists it"))
        self.assertIn("Cleanup complete: deleted 3 manifests, 0 failed", output)
        self.assertIn("::notice::3 deletes were confirmed from the listing", output)

    def test_a_denied_delete_that_is_still_listed_stops_the_run(self):
        code, output, deletes = self.run_cleanup("refused")
        self.assertEqual(1, code)
        self.assertEqual(["old"], deletes)
        self.assertIn("gcloud delete returned PERMISSION_DENIED", output)
        self.assertIn("outcome remains unconfirmed", output)
        self.assertNotIn("Cleanup complete", output)

    def test_stalled_delete_stops_with_outcome_unconfirmed(self):
        code, output, deletes = self.run_cleanup("stalled")
        self.assertEqual(1, code)
        self.assertEqual(["old"], deletes)
        self.assertIn("gcloud delete exceeded 0.5s", output)
        self.assertIn("outcome remains unconfirmed", output)

    def test_partial_failures_fail_the_job(self):
        code, output, deletes = self.run_cleanup("failed")
        self.assertEqual(1, code)
        self.assertEqual(["old", "older"], deletes)
        self.assertNotIn("Cleanup complete", output)

    def test_live_images_and_their_children_are_preserved(self):
        code, _, deletes = self.run_cleanup("healthy")
        self.assertEqual(0, code)
        self.assertEqual(["old", "old-child", "older"], deletes)

    def test_dry_run_never_deletes(self):
        code, output, deletes = self.run_cleanup("healthy", dry_run=True)
        self.assertEqual(0, code)
        self.assertEqual([], deletes)
        self.assertIn("would delete old", output)

    def test_out_of_time_starts_no_image_and_ends_cleanly(self):
        code, output, deletes = self.run_cleanup("healthy", env={"MAX_RUN_SECONDS": "0.000001"})
        self.assertEqual(0, code)
        self.assertEqual([], deletes)
        self.assertIn("out of time: 2 older images left for the next run", output)
        self.assertIn("::notice::Stopped at the 1e-06-second limit: deleted 0 manifests, 2 older images left", output)
        self.assertNotIn("Cleanup complete", output)

    def test_no_limit_when_the_budget_is_zero(self):
        code, output, deletes = self.run_cleanup("healthy", env={"MAX_RUN_SECONDS": "0"})
        self.assertEqual(0, code)
        self.assertEqual(["old", "old-child", "older"], deletes)
        self.assertIn("deleted 3 manifests", output)

    def test_the_first_refusal_is_quoted_once(self):
        _, output, _ = self.run_cleanup("blocked")
        self.assertEqual(1, output.count("first refusal, in gcloud's words: ERROR: PERMISSION_DENIED: waiting for operations/123"))


class ParallelPackagesTest(unittest.TestCase):
    def run_packages(self, prune, names, parallel):
        output = io.StringIO()
        listing = '[' + ",".join('{"package":"r/%s"}' % n for n in names) + ']'
        with tempfile.NamedTemporaryFile("w") as in_use, (
            patch.dict(os.environ, {"MAX_PARALLEL_PACKAGES": str(parallel), "DRY_RUN": "false"})
        ), patch.object(sys, "argv", ["x", "r", in_use.name]), patch.object(
            pruner, "gcloud", side_effect=lambda *a: "token" if a[0] == "auth" else listing
        ), patch.object(pruner.Pruner, "prune", prune), contextlib.redirect_stdout(output):
            code = pruner.run_cleanup()
        return code, output.getvalue()

    def test_packages_run_side_by_side_and_report_in_whole_blocks(self):
        import threading
        together = threading.Barrier(3, timeout=5)

        def prune(self, pkg, token):
            self.say(f"--- {pkg} ---")
            together.wait()  # passes only if all three are running at once
            self.count(deleted=2)
            self.say(f"  end of {pkg}")

        code, output = self.run_packages(prune, ["a", "b", "c"], parallel=3)
        self.assertEqual(0, code)
        self.assertIn("Cleanup complete: deleted 6 manifests, 0 failed", output)
        for name in "abc":
            self.assertIn(f"--- r/{name} ---\n  end of r/{name}\n", output, "a package's lines stay together")

    def test_one_package_stopping_stops_the_others_and_fails_the_run(self):
        import threading
        started = threading.Event()
        saw_stop = []

        def prune(self, pkg, token):
            if pkg == "r/a":
                started.wait(5)
                raise pruner.CleanupStopped("delete of r/a@x; outcome remains unconfirmed")
            started.set()
            saw_stop.append(self.stop.wait(5))

        code, output = self.run_packages(prune, ["a", "b"], parallel=2)
        self.assertEqual(1, code)
        self.assertEqual([True], saw_stop)
        self.assertIn("::error::delete of r/a@x; outcome remains unconfirmed", output)
        self.assertNotIn("Cleanup complete", output)

    def test_a_package_that_cannot_be_listed_fails_the_run_but_not_the_others(self):
        import subprocess

        def prune(self, pkg, token):
            if pkg == "r/a":
                raise subprocess.CalledProcessError(1, ["gcloud"])
            self.count(deleted=1)

        code, output = self.run_packages(prune, ["a", "b"], parallel=2)
        self.assertEqual(1, code)
        self.assertIn("::warning::could not prune r/a", output)
        self.assertIn("Cleanup incomplete: deleted 1 manifests, 1 failed", output)


if __name__ == "__main__":
    unittest.main()
