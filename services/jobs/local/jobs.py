#!/usr/bin/env python3
"""Run job fixture suites and reproducible local profiles (macOS/Linux)."""

import argparse
from collections import Counter
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid
import xml.etree.ElementTree as ET
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
JOBS = HERE.parent
SERVICES = JOBS.parent
FAMILIES = {p.name: p for p in sorted((JOBS / "internal/jobs").iterdir()) if p.is_dir()}
FAMILIES.update(
    {
        "housing": SERVICES / "house-price-collector",
        "python-extractors": SERVICES / "report-extractor",
    }
)


# Existing opt-in integration suites. Each family gets its own disposable
# cluster; its tests can safely create databases and exercise migrations.
DB_SUITES = {
    "housing": ["HOUSING_TEST_DB_URL"],
    "ownership": ["OWNERSHIP_TEST_POSTGRES_URL"],
    "alerts": ["ALERTS_TEST_DATABASE_URL"],
    "announcements": ["ANNOUNCEMENTS_TEST_DATABASE_URL"],
    "economy": ["ECONOMY_TEST_DATABASE_URL"],
    "influence": [
        "AEC_TEST_DATABASE_URL",
        "REGISTER_TEST_DATABASE_URL",
        "INFLUENCE_TEST_DATABASE_URL",
    ],
    "keymetrics": ["KEY_METRICS_TEST_DATABASE_URL"],
    "marketdata": ["INDEXSYNC_TEST_DATABASE_URL", "PRICE_TEST_DATABASE_URL"],
    "picks": ["PICKS_TEST_DATABASE_URL"],
    "shortdatasync": ["SHORTDATASYNC_TEST_DATABASE_URL"],
    "strategies": [
        "STRATEGIES_BACKTEST_DATABASE_URL",
        "STRATEGIES_DAILY_DATABASE_URL",
        "STRATEGIES_PARITY_DATABASE_URL",
    ],
}


# Most suites create their own schema. These also exercise migrated public tables.
DB_MIGRATIONS = {
    "influence": (1, 53, 55, 75, 96, 98, 101, 102, 103, 105, 106, 123),
    "housing": (53, 55, 61, 66, 67, 76, 78, 110, 111, 126),
    "ownership": (17, 137, 154),
}


def schedules():
    chart = SERVICES.parent / "deploy/kubernetes/jobs/chart/values.yaml"
    values = json.loads(subprocess.check_output(["yq", "-o=json", ".", chart]))
    for name, job in values["jobs"].items():
        if job["image"] == "reportExtractor":
            family = "python-extractors"
        elif job["image"] == "housePriceCollector":
            family = "housing"
        else:
            family = job["args"][0].replace("-", "")
        if family not in FAMILIES:
            raise ValueError(f"{name} has no local fixture family ({family})")
        print(f"{name:34} {family:20} {job['schedule']}")
    for name, monitor in values.get("schedulerMonitors", {}).items():
        print(f"{name:34} {'HTTP scheduler':20} {monitor['schedule']}")


def fixture_env(home, args):
    # Keep tool caches, but never load a developer's database, cloud, email or
    # LLM settings into fixture processes. Some historical tests use DATABASE_URL.
    env = {
        k: os.environ[k]
        for k in ("PATH", "TMPDIR", "GOTMPDIR", "GOROOT", "SYSTEMROOT")
        if k in os.environ
    }
    cache = json.loads(
        subprocess.check_output(
            ["go", "env", "-json", "GOPATH", "GOCACHE", "GOMODCACHE"], text=True
        )
    )
    env.update(
        cache,
        HOME=str(home),
        LC_ALL="C",
        GOWORK="off",
        GOMAXPROCS=str(args.cpus),
        GOMEMLIMIT=args.memory,
        PYTHONDONTWRITEBYTECODE="1",
    )
    return env


def run_to_log(cmd, cwd, env, log, wall_seconds=None):
    start = time.monotonic()
    timed_out = False
    with log.open("w") as f, subprocess.Popen(
        cmd,
        cwd=cwd,
        env=env,
        stdout=f,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    ) as proc:
        try:
            if wall_seconds is None:
                _, status, usage = os.wait4(proc.pid, 0)
            else:
                deadline = start + wall_seconds
                while True:
                    pid, status, usage = os.wait4(proc.pid, os.WNOHANG)
                    if pid:
                        break
                    if time.monotonic() >= deadline:
                        if timed_out:
                            os.killpg(proc.pid, signal.SIGKILL)
                            _, status, usage = os.wait4(proc.pid, 0)
                            break
                        os.killpg(proc.pid, signal.SIGTERM)
                        timed_out = True
                        deadline = time.monotonic() + 5
                    time.sleep(0.02)
        except KeyboardInterrupt:
            os.killpg(proc.pid, signal.SIGKILL)
            raise
        proc.returncode = os.waitstatus_to_exitcode(status)
    return {
        "exit": 124 if timed_out else proc.returncode,
        "timed_out": timed_out,
        "peak_rss_bytes": usage.ru_maxrss * (1 if sys.platform == "darwin" else 1024),
        "user_cpu_seconds": round(usage.ru_utime, 3),
        "system_cpu_seconds": round(usage.ru_stime, 3),
        "seconds": round(time.monotonic() - start, 3),
        "log": log.name,
    }


def suite(name, args, env, out):
    path = FAMILIES[name]
    profiling = args.action == "profile"
    if name == "python-extractors":
        cmd = [args.python]
        if profiling:
            cmd += ["-m", "cProfile", "-o", str(out / "python.prof")]
        cmd += ["-m", "pytest", "-q", "--disable-warnings", "-p", "no:cacheprovider"]
        cmd += ["--junitxml", str(out / "pytest.xml")]
        if args.match:
            cmd += ["-k", args.match]
    else:
        cmd = [
            "go",
            "test",
            "-json",
            "-short",
            "-count=1",
            "-p=1",
            "-timeout",
            args.timeout,
        ]
        if args.match:
            cmd += ["-run", args.match]
        if profiling:
            for kind in ("cpu", "mem", "block", "mutex"):
                cmd += [f"-{kind}profile={out / (kind + '.pprof')}"]
            # The Go test driver otherwise leaves its profile binary in the checkout.
            cmd += ["-o", str(out / "fixture.test"), "."]
        else:
            cmd += ["./..."]
    receipt = run_to_log(cmd, path, env, out / f"{name}.log")
    counts = Counter()
    if name == "python-extractors" and (out / "pytest.xml").is_file():
        for case in ET.parse(out / "pytest.xml").iter("testcase"):
            if case.find("skipped") is not None:
                counts["skip"] += 1
            elif case.find("failure") is not None or case.find("error") is not None:
                counts["fail"] += 1
            else:
                counts["pass"] += 1
    elif name != "python-extractors":
        with (out / receipt["log"]).open() as log:
            for line in log:
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                if event.get("Test") and event["Action"] in ("pass", "skip", "fail"):
                    counts[event["Action"]] += 1
    receipt["tests"] = dict(counts)
    if not counts["pass"] and not receipt["exit"]:
        receipt.update(exit=1, error="no passing tests matched")
    return receipt


@contextmanager
def postgres(args, env, home, out):
    # Keep socket paths short even when the profile output is on a mounted drive.
    with tempfile.TemporaryDirectory(prefix="sj-", dir="/tmp") as scratch:

        def pg(tool, *flags, **kwargs):
            exe = str(Path(args.pg_bin) / tool) if args.pg_bin else tool
            return subprocess.run(
                [exe, *flags], check=True, env=env, cwd=home, **kwargs
            )

        pg(
            "initdb",
            "-D",
            str(Path(scratch) / "data"),
            "-U",
            "fixture",
            "-A",
            "trust",
            "--no-locale",
            "--encoding=UTF8",
            stdout=subprocess.DEVNULL,
        )
        pg(
            "pg_ctl",
            "-D",
            str(Path(scratch) / "data"),
            "-l",
            str(out / "postgres.log"),
            "-o",
            f"-k {scratch} -c listen_addresses=''",
            "-w",
            "start",
            stdout=subprocess.DEVNULL,
        )
        try:
            yield f"postgresql://fixture@localhost/postgres?host={quote(scratch,safe='')}", pg
        finally:
            pg(
                "pg_ctl",
                "-D",
                str(Path(scratch) / "data"),
                "-m",
                "immediate",
                "-w",
                "stop",
                stdout=subprocess.DEVNULL,
            )


def replay(args, env, out, home):
    python_job = args.runtime == "python-extractors"
    command = args.job_args
    if python_job:
        script = command[0]
        # Production entry points, resolved against the extractor directory.
        if script not in (
            "extract_director_trades.py",
            "extract_reports_concurrent.py",
        ):
            raise ValueError(
                "expected a director-trades or financial-report extractor script"
            )
        binary = Path(args.python)
        cmd = [
            args.python,
            "-m",
            "cProfile",
            "-o",
            str(out / "python.prof"),
            str(FAMILIES["python-extractors"] / script),
            *command[1:],
        ]
    else:
        binary = args.binary or out / args.runtime
        if not args.binary:
            path, target = (
                (JOBS, "./cmd/shorted")
                if args.runtime == "shorted"
                else (SERVICES, "./house-price-collector")
            )
            build = run_to_log(
                ["go", "build", "-o", str(binary), target], path, env, out / "build.log"
            )
            if build["exit"]:
                return build
        cmd = [str(binary), "-profile-dir", str(out / "profiles"), *command]
    with postgres(args, env, home, out) as (dsn, pg):
        if args.seed:
            pg(
                "psql",
                "-Xq",
                "-v",
                "ON_ERROR_STOP=1",
                "-v",
                f"groups={args.groups}",
                "-d",
                dsn,
                "-f",
                str(args.seed),
            )
        summary = run_to_log(
            cmd,
            home,
            dict(env, DATABASE_URL=dsn, SHORTED_MAX_WORKERS=str(args.workers)),
            out / "job.log",
            args.wall_seconds,
        )
        if not python_job:
            with open(binary, "rb") as f:
                summary["binary_sha256"] = hashlib.file_digest(f, "sha256").hexdigest()
        if summary["exit"]:
            return summary
        if args.check:
            # Operator-provided fixture assertions use SQL errors to fail the run.
            pg("psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-d", dsn, "-f", str(args.check))
        if args.action == "run":
            return summary
        # Validate each member, its exact partner and the primary flag, as well
        # as the singleton. Produce a stable digest for comparing revisions.
        sql = """SELECT id, COALESCE(cluster_id::text,''), COALESCE(cluster_is_primary,false)::int
                 FROM news_articles ORDER BY id"""
        rows = pg("psql", "-XAt", "-d", dsn, "-c", sql, stdout=subprocess.PIPE).stdout

        def article(key):
            return str(uuid.UUID(bytes=hashlib.md5(key.encode()).digest()))

        members = {
            key: (cluster, primary)
            for key, cluster, primary in (
                line.split("|") for line in rows.decode().splitlines()
            )
        }
        clusters = set()
        for i in range(1, args.groups + 1):
            newer, older = members[article(f"{i}/1")], members[article(f"{i}/2")]
            if not newer[0] or newer != (older[0], "0") or older[1] != "1":
                raise ValueError(f"wrong membership or primary for fixture story {i}")
            clusters.add(older[0])
        if (
            len(clusters) != args.groups
            or members[article("single")] != ("", "0")
            or len(members) != 2 * args.groups + 1
        ):
            raise ValueError("wrong cluster count, row count or singleton")
        return dict(
            summary,
            rows=len(members),
            clusters=len(clusters),
            sha256=hashlib.sha256(rows).hexdigest(),
        )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("action", choices=("list", "verify", "profile", "replay", "run"))
    ap.add_argument("family", nargs="?", help="fixture family (verify defaults to all)")
    ap.add_argument(
        "--out", type=Path, help="new directory for receipts, logs and profiles"
    )
    ap.add_argument("--cpus", type=int, default=2, help="Go runtime parallelism")
    ap.add_argument(
        "--workers", type=int, default=2, help="worker ceiling on CLI replay"
    )
    ap.add_argument("--memory", default="512MiB", help="Go runtime soft memory limit")
    ap.add_argument("--timeout", default="10m", help="timeout per Go test package")
    ap.add_argument("--match", help="Go test regex or pytest -k expression")
    ap.add_argument(
        "--python",
        default=sys.executable,
        help="Python interpreter with extractor dependencies",
    )
    ap.add_argument(
        "--schedules",
        action="store_true",
        help="list the chart schedules and owning fixture families (requires yq)",
    )
    ap.add_argument(
        "--postgres",
        action="store_true",
        help="enable local PostgreSQL integration fixtures",
    )
    ap.add_argument(
        "--pg-bin", help="PostgreSQL bin directory if tools are outside PATH"
    )
    ap.add_argument(
        "--binary", type=Path, help="reuse a built shorted binary for replay"
    )
    ap.add_argument(
        "--groups",
        type=int,
        default=1000,
        help="pairs of articles generated for replay",
    )
    ap.add_argument(
        "--runtime",
        choices=("shorted", "housing", "python-extractors"),
        default="shorted",
    )
    ap.add_argument(
        "--seed", type=Path, help="SQL fixture to load into a fresh local database"
    )
    ap.add_argument(
        "--check", type=Path, help="SQL assertions to run after a successful local job"
    )
    ap.add_argument(
        "--wall-seconds",
        type=int,
        default=1800,
        help="wall-clock deadline for a job run or replay",
    )
    argv = sys.argv[1:]
    sep = argv.index("--") if "--" in argv else len(argv)
    args = ap.parse_args(argv[:sep])
    args.job_args = argv[sep + 1 :]
    if args.action == "run":
        if not args.job_args or args.family:
            ap.error("run needs a job command after --")
    elif args.job_args or args.seed or args.check or args.runtime != "shorted":
        ap.error("--runtime, --seed, --check and trailing job arguments belong to run")
    if args.action == "replay":
        args.seed = HERE / "cluster.sql"
        args.job_args = ["news", "-run-mode", "cluster-news"]
    for key in ("seed", "check"):
        if getattr(args, key):
            setattr(args, key, getattr(args, key).resolve(strict=True))
    if args.action == "list":
        if args.schedules:
            schedules()
        else:
            print("\n".join(FAMILIES))
        return 0
    if args.family and args.family not in FAMILIES:
        ap.error("unknown family; use list")
    if args.action == "replay" and (args.family or args.match):
        ap.error("replay runs the seeded news clustering job")
    if args.pg_bin:
        args.pg_bin = str(Path(args.pg_bin).resolve(strict=True))
    args.python = os.path.abspath(shutil.which(args.python) or args.python)
    if min(args.cpus, args.workers, args.groups, args.wall_seconds) < 1:
        ap.error("cpus, workers, groups and wall-seconds must be positive")
    if args.binary:
        args.binary = args.binary.resolve(strict=True)
    if args.out:
        out = args.out.resolve()
        out.mkdir(mode=0o700, exist_ok=False)
    else:
        out = Path(tempfile.mkdtemp(prefix="shorted-jobs-"))
    print(f"Artifacts: {out}", flush=True)
    receipt = {
        "revision": subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=JOBS, text=True
        ).strip(),
        "dirty_checkout": bool(
            subprocess.check_output(["git", "status", "--porcelain"], cwd=JOBS)
        ),
        "platform": platform.platform(),
        "go": subprocess.check_output(["go", "version"], text=True).strip(),
        "action": args.action,
        "postgres_tests": args.postgres,
        "gomaxprocs": args.cpus,
        "gomemlimit": args.memory,
        "max_workers": args.workers,
        "results": {},
    }
    with tempfile.TemporaryDirectory(prefix="shorted-fixtures-") as home:
        env = fixture_env(home, args)
        names = (
            (["news-cluster"] if args.action == "replay" else [args.runtime])
            if args.action in ("replay", "run")
            else ([args.family] if args.family else FAMILIES)
        )
        for name in names:
            family_out = out
            if args.action == "profile" and not args.family:
                family_out = out / name
                family_out.mkdir(mode=0o700)
            try:
                if args.action in ("replay", "run"):
                    result = replay(args, env, out, home)
                elif args.postgres and name in DB_SUITES:
                    with postgres(args, env, home, family_out) as (dsn, pg):
                        for version in DB_MIGRATIONS.get(name, ()):
                            (migration,) = (SERVICES / "migrations").glob(
                                f"{version:06}_*.up.sql"
                            )
                            pg(
                                "psql",
                                "-Xq",
                                "-v",
                                "ON_ERROR_STOP=1",
                                "-d",
                                dsn,
                                "-f",
                                str(migration),
                                stdout=subprocess.DEVNULL,
                            )
                        result = suite(
                            name,
                            args,
                            dict(env, **dict.fromkeys(DB_SUITES[name], dsn)),
                            out,
                        )
                else:
                    result = suite(name, args, env, family_out)
                if family_out != out and "log" in result:
                    result["log"] = str(Path(name) / result["log"])
            except (
                OSError,
                ValueError,
                KeyError,
                subprocess.CalledProcessError,
            ) as exc:
                result = {"exit": 1, "error": str(exc)}
            receipt["results"][name] = result
            print(name, json.dumps(result), flush=True)
            (out / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    return int(any(r["exit"] for r in receipt["results"].values()))


if __name__ == "__main__":
    sys.exit(main())
