import json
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
