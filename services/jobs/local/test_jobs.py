import json
from contextlib import nullcontext
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import jobs


class LocalJobTests(unittest.TestCase):
    def test_fixture_environment_excludes_operator_credentials(self):
        args = SimpleNamespace(cpus=2, memory="256MiB", workers=1)
        with patch.dict(
            "os.environ", {"DATABASE_URL": "sentinel", "OPENROUTER_API_KEY": "sentinel"}
        ):
            env = jobs.fixture_env("/fixture", args)
        self.assertNotIn("DATABASE_URL", env)
        self.assertNotIn("OPENROUTER_API_KEY", env)
        self.assertEqual(env["HOME"], "/fixture")

    def test_timed_out_job_cannot_report_success(self):
        with tempfile.TemporaryDirectory() as tmp:
            result = jobs.run_to_log(
                [
                    sys.executable,
                    "-c",
                    "import signal,time; signal.signal(signal.SIGTERM,lambda *_:exit(0));time.sleep(60)",
                ],
                tmp,
                {},
                Path(tmp) / "job.log",
                wall_seconds=1,
            )
        self.assertEqual(result["exit"], 124)
        self.assertTrue(result["timed_out"])

    def test_profile_matrix_keeps_database_profiles_in_the_family_directory(self):
        def record(name, args, env, out):
            (out / "cpu.pprof").touch()
            (out / "fixture.log").touch()
            return {"exit": 0, "log": "fixture.log"}

        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "matrix"
            with patch.object(
                sys, "argv", ["jobs.py", "profile", "--postgres", "--out", str(out)]
            ), patch.object(
                jobs, "FAMILIES", {"alerts": None, "signals": None}
            ), patch.object(
                jobs, "postgres", return_value=nullcontext(("socket", None))
            ), patch.object(
                jobs, "suite", side_effect=record
            ):
                self.assertEqual(jobs.main(), 0)
            results = json.loads((out / "receipt.json").read_text())["results"]
            for name, result in results.items():
                self.assertTrue((out / result["log"]).is_file())
                self.assertTrue((out / name / "cpu.pprof").is_file())
            self.assertFalse((out / "cpu.pprof").exists())

    def test_failed_suite_keeps_its_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "evidence"
            check = subprocess.run(
                [
                    sys.executable,
                    str(jobs.HERE / "jobs.py"),
                    "verify",
                    "python-extractors",
                    "--python",
                    "/missing-fixture-python",
                    "--out",
                    str(out),
                ],
                capture_output=True,
            )
            self.assertNotEqual(check.returncode, 0)
            self.assertNotEqual(
                json.loads((out / "receipt.json").read_text())["results"][
                    "python-extractors"
                ]["exit"],
                0,
            )
