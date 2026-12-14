#!/usr/bin/env python3
"""Show the local council worker, BrandBrain agent and production housing schedule."""
import base64
import http.client
import json
import os
from pathlib import Path
import subprocess
import sys


def run(*args):
    return subprocess.run(args, capture_output=True, text=True, timeout=30)


def council():
    result = run("launchctl", "print", f"gui/{os.getuid()}/com.shorted.housing-council-regional")
    result.check_returncode()
    fields = {}
    for line in result.stdout.splitlines():
        key, _, value = line.strip().partition(" = ")
        if key in {"state", "runs", "last exit code"} and key not in fields:
            fields[key] = value
    # The wrapper's status mode opens a read-only transaction and never fetches ABS.
    probe = run("/bin/bash", str(Path(__file__).with_name("run-housing-council-regional.sh")), "--status")
    probe.check_returncode()
    receipt = next(line.split("source=", 1)[1] for line in (probe.stdout + probe.stderr).splitlines()
                   if "source=abs_regional_lga status=" in line)
    fields["receipt"] = dict(field.split("=", 1) for field in ("source=" + receipt).split() if "=" in field)
    return fields


def brandbrain():
    config = Path.home() / ".brandbrain"
    agent = json.loads((config / "agent.pid").read_text())
    pid, port = int(agent["pid"]), int(agent["diag_port"])
    listeners = run("/usr/sbin/lsof", "-nP", "-a", "-p", str(pid),
                    f"-iTCP@127.0.0.1:{port}", "-sTCP:LISTEN", "-t")
    process = run("/bin/ps", "-p", str(pid), "-o", "comm=")
    if listeners.stdout.strip() != str(pid) or Path(process.stdout.strip()).name != "brandbrain-agent-runtime":
        raise RuntimeError("BrandBrain listener unavailable")
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request("GET", "/control/v1/housing-crawl/status", headers={
            "X-Agent-Control-Secret": (config / "control_secret").read_text().strip()
        })
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(f"HTTP {response.status}")
        data = json.load(response)
        return {"state": data["state"], "portal_drain_enabled": data["jobs"]["drain"]["enabled"]}
    finally:
        conn.close()


def backup_target_verified(target):
    expected_uri = ("https://australia-southeast2-run.googleapis.com/apis/run.googleapis.com/"
                    "v1/namespaces/rosy-clover-477102-t5/jobs/house-price-collector:run")
    if target.get("httpMethod") != "POST" or target.get("uri") != expected_uri:
        return False
    try:
        body = json.loads(base64.b64decode(target["body"], validate=True))
    except (KeyError, TypeError, ValueError):
        return False
    return body == {"overrides": {"container_overrides": [{"args": ["-mode", "council-regional-backup"]}]}}


def cloud_schedules():
    jobs = {"cloud_scheduler": "house-price-collector-monthly",
            "cloud_council_backup": "house-price-collector-council-regional-backup"}
    cmd = run("gcloud", "scheduler", "jobs", "list",
              "--project=rosy-clover-477102-t5", "--location=australia-southeast1",
              "--filter=name~'/(house-price-collector-monthly|house-price-collector-council-regional-backup)$'",
              "--format=json(name,state,schedule,timeZone,lastAttemptTime,status.code,"
              "httpTarget.httpMethod,httpTarget.uri,httpTarget.body)")
    cmd.check_returncode()
    by_name = {job["name"].rsplit("/", 1)[-1]: job for job in json.loads(cmd.stdout)}
    schedules = {}
    for label, name in jobs.items():
        row = by_name.get(name)
        if row is None:
            schedules[label] = {"error": "scheduler_missing"}
            continue
        target = row.pop("httpTarget", {})
        if label == "cloud_council_backup":
            row["target_verified"] = backup_target_verified(target)
        schedules[label] = row
    return schedules


def main():
    failed = False
    for label, probe in (("local_council", council), ("brandbrain", brandbrain)):
        try:
            value = probe()
            if label == "local_council":
                failed |= (value.get("last exit code", "0") not in {"0", "(never exited)"}
                           or value["receipt"].get("last_outcome") == "error")
            elif label == "brandbrain":
                failed |= value["state"] != "active"
        except (OSError, ValueError, StopIteration, KeyError, RuntimeError, http.client.HTTPException, subprocess.SubprocessError) as exc:
            value = {"error": type(exc).__name__}
            failed = True
        print(label, json.dumps(value, sort_keys=True))
    try:
        schedules = cloud_schedules()
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        schedules = {label: {"error": type(exc).__name__}
                     for label in ("cloud_scheduler", "cloud_council_backup")}
    for label, value in schedules.items():
        code = value.get("status", {}).get("code")
        never_attempted = code in (-1, "-1") and not value.get("lastAttemptTime")
        failed |= value.get("state") != "ENABLED" or (code not in (None, 0, "0") and not never_attempted)
        if label == "cloud_council_backup":
            failed |= value.get("target_verified") is not True
        print(label, json.dumps(value, sort_keys=True))
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
