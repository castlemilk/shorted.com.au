"""Run Go tests once, retry failing packages once, and retain both results."""

import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import time

TERMINAL = {"pass", "fail", "skip"}
ACTIONS = TERMINAL | {"start", "run", "pause", "cont", "bench", "output", "attr"}
PACKAGE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.~+/-]{0,239}")
CASE = re.compile(r"[A-Za-z][A-Za-z0-9_]{0,159}")
MAX_CASES = 2000
MAX_PACKAGES = 600


def run_attempt(args, expected_packages=None):
    started_at = time.monotonic()
    packages = {}
    cases = []
    case_count = 0
    case_failures = set()
    started = set()
    build_failed = False
    error = None

    # stderr stays on the console. Test/build output in Go's stdout stream is
    # replayed on the console and excluded from the report.
    with subprocess.Popen(["go", "test", "-json", *args], stdout=subprocess.PIPE,
                          text=True, encoding="utf-8", errors="replace") as process:
        for number, line in enumerate(process.stdout, 1):
            try:
                event = json.loads(line)
                action = event["Action"]
                if action == "build-fail":
                    build_failed = True
                    continue
                if action in {"output", "build-output"}:
                    sys.stdout.write(event["Output"])
                    continue
                if action not in ACTIONS:
                    raise ValueError("unexpected action")
                package = event["Package"]
                if not PACKAGE.fullmatch(package):
                    raise ValueError("invalid package")
                if action == "start":
                    started.add(package)
                if action not in TERMINAL:
                    continue
                elapsed = event["Elapsed"]
                if not isinstance(elapsed, (int, float)) or not math.isfinite(elapsed) or elapsed < 0:
                    raise ValueError("invalid elapsed time")
                result = {"package": package, "outcome": action, "elapsed_seconds": elapsed}
                if "Test" not in event:
                    if package in packages:
                        raise ValueError("duplicate package result")
                    packages[package] = result
                    build_failed |= bool(event.get("FailedBuild"))
                else:
                    # Keep source-level case names. Generated subtest labels may
                    # contain dynamic input or identifiers, so report the parent.
                    name = event["Test"]
                    if action == "fail":
                        case_failures.add(package)
                    if CASE.fullmatch(name):
                        case_count += 1
                        if len(cases) < MAX_CASES:
                            cases.append({**result, "name": name})
                        elif action == "fail":
                            index = next((i for i, c in enumerate(cases) if c["outcome"] != "fail"), None)
                            if index is not None:
                                cases[index] = {**result, "name": name}
            except (ValueError, KeyError, TypeError):
                error = error or f"invalid Go JSON event at line {number}"
        status = process.wait()

    failed = {package for package, record in packages.items() if record["outcome"] == "fail"}
    if not packages or started != packages.keys():
        error = error or "missing package results"
    if expected_packages is not None and expected_packages != packages.keys():
        error = error or "retry results did not match the failed packages"
    if case_failures - failed:
        error = error or "Go test failures did not match the reported package results"
    if status not in {0, 1}:
        error = error or "Go test exited abnormally"
    if (status == 0) != (not failed and not build_failed):
        error = error or "Go exit status did not match the reported results"

    package_results = sorted(packages.values(), key=lambda p: (p["outcome"] != "fail", p["package"]))
    return {
        "exit_code": status,
        "elapsed_seconds": round(time.monotonic() - started_at, 3),
        "package_count": len(packages),
        "packages": package_results[:MAX_PACKAGES],
        "case_count": case_count,
        "cases": cases,
        "build_failed": build_failed,
        "report_error": error,
    }, failed


def write_report(outcome, attempts):
    destination = os.environ.get("GO_TEST_REPORT")
    if not destination:
        return
    path = Path(destination)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps({"schema_version": 1, "outcome": outcome, "attempts": attempts},
                               separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(path)


def result(outcome, attempts, code):
    write_report(outcome, attempts)
    if outcome == "invalid_report":
        print(f"::error::go test: {attempts[-1]['report_error']}")
    return code


def main(args):
    first, failed = run_attempt(args)
    attempts = [first]
    if first["report_error"]:
        return result("invalid_report", attempts, 1)
    if first["build_failed"]:
        return result("build_failed", attempts, 1)
    if not failed:
        return result("passed", attempts, 0)

    examples = ", ".join(sorted(failed)[:20])
    failed_cases = ", ".join(sorted({c["name"] for c in first["cases"] if c["outcome"] == "fail"})[:20])
    detail = f"{len(failed)} package(s): {examples} (test cases: {failed_cases or 'none reported'})"
    print(f"::warning::go test: rerunning failed packages once: {detail}", flush=True)
    write_report("retry_pending", attempts)
    retry_flags = [arg for arg in args if arg != "." and not arg.startswith("./")]
    retry, still_failed = run_attempt(["-count=1", *retry_flags, *sorted(failed)], failed)
    attempts.append(retry)
    if retry["report_error"]:
        return result("invalid_report", attempts, 1)
    if still_failed or retry["build_failed"]:
        print(f"::error::go test: failed on both runs: {', '.join(sorted(still_failed)[:20])}")
        return result("failed_after_retry", attempts, 1)

    print(f"::warning::go test: the rerun passed. First attempt failed in {detail}")
    return result("passed_after_retry", attempts, 0)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
