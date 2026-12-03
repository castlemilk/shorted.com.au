import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import test from "node:test";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const deployDir = join(repoRoot, "services/house-price-collector/deploy");
const commonScript = join(deployDir, "housing-crawl-common.sh");
// docs/housing-architecture.md is a redirect stub since the doc set was split
// into docs/feature/housing/ — point the drift guards at the real file, or they
// silently assert against a nine-line stub and pass for the wrong reason.
const housingArchitecture = join(repoRoot, "docs/feature/housing/architecture.md");

function readDeploy(file) {
  return readFileSync(join(deployDir, file), "utf8");
}

function plistSchedule(source) {
  const schedule = source.match(
    /<key>StartCalendarInterval<\/key>([\s\S]*?)(?=<key>StandardOutPath<\/key>)/,
  );
  assert.ok(schedule, "expected a StartCalendarInterval schedule");
  return schedule[1];
}

function waitForExit(child) {
  return new Promise((resolvePromise, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolvePromise({ code, signal }));
  });
}

async function waitForMatch(path, pattern, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(path) && pattern.test(readFileSync(path, "utf8"))) return true;
    await new Promise((resolvePromise) => setImmediate(resolvePromise));
  }
  return false;
}

function makeFakeCollector(root) {
  const fakeBin = join(root, "fake-collector.sh");
  writeFileSync(
    fakeBin,
    `#!/usr/bin/env bash
set -u
count=0
if [[ -f "\${FAKE_COUNT_FILE:-}" ]]; then count="$(cat "$FAKE_COUNT_FILE")"; fi
count=$((count + 1))
if [[ -n "\${FAKE_COUNT_FILE:-}" ]]; then printf '%s\\n' "$count" > "$FAKE_COUNT_FILE"; fi
if [[ -n "\${FAKE_FIRST_LINE:-}" ]]; then printf '%s\\n' "$FAKE_FIRST_LINE"; fi
if [[ "\${FAKE_SIGNAL_FD3:-}" == "1" ]]; then printf 'started\\n' >&3; fi
if [[ "\${FAKE_WAIT_STDIN:-}" == "1" ]]; then read -r _; fi
case "\${FAKE_SCENARIO:-empty}" in
  stream) printf '%s\\n' '[agent] done: processed 0 job(s)' ;;
  rc3) printf '%s\\n' '[agent] done: processed 1 job(s)'; exit 3 ;;
  drain_then_empty)
    if [[ "$count" -eq 1 ]]; then
      printf '%s\\n' '[agent] done: processed 2 job(s)'
    else
      printf '%s\\n' '[agent] no more jobs'
    fi
    ;;
  zero) printf '%s\\n' '[agent] done: processed 0 job(s)' ;;
esac
`,
    { mode: 0o755 },
  );
  return fakeBin;
}

// The re-warm retry knobs are pinned by every caller on purpose. Production
// waits CRAWL_REWARM_COOLDOWN_SEC (900) between re-warm retries; inheriting that
// default here made this suite sleep for half an hour and get killed by the
// job's 5-minute timeout. A test of the drain's CONTRACT must not also be a test
// of its patience.
function runDrain({ scenario, maxRounds = "4", rewarmRetries = "0" }) {
  const root = mkdtempSync(join(tmpdir(), "housing-drain-contract-"));
  const fakeBin = makeFakeCollector(root);
  const log = join(root, "drain.log");
  const countFile = join(root, "count");
  const command = `source "$COMMON_SCRIPT"; BIN="$FAKE_BIN"; LOG="$FAKE_LOG"; CRAWL_DRAIN_MAX_ROUNDS="$MAX_ROUNDS"; CRAWL_REWARM_COOLDOWN_SEC=0; CRAWL_REWARM_MAX_RETRIES="$REWARM_RETRIES"; hc_drain_until_empty`;
  const result = spawnSync("/bin/bash", ["-c", command], {
    encoding: "utf8",
    env: {
      ...process.env,
      COMMON_SCRIPT: commonScript,
      FAKE_BIN: fakeBin,
      FAKE_LOG: log,
      FAKE_COUNT_FILE: countFile,
      FAKE_SCENARIO: scenario,
      MAX_ROUNDS: maxRounds,
      REWARM_RETRIES: rewarmRetries,
      TMPDIR: root,
    },
  });
  return {
    ...result,
    count: Number(readFileSync(countFile, "utf8")),
    log: readFileSync(log, "utf8"),
    captures: readdirSync(root).filter((file) => file.startsWith("shorted-housing-drain.")),
  };
}

test("launchd ships only the reviewed NSW VG and ABS council inputs", () => {
  const templates = readdirSync(deployDir).filter((name) => name.endsWith(".plist.template")).sort();
  assert.deepEqual(templates, [
    "com.shorted.housing-council-regional.plist.template",
    "com.shorted.housing-vg-nsw.plist.template",
  ]);

  for (const input of ["council-regional", "vg-nsw"]) {
    const official = readDeploy(`com.shorted.housing-${input}.plist.template`);
    assert.ok(official.includes(`/run-housing-${input}.sh</string>`), `expected the ${input} wrapper`);
    assert.match(plistSchedule(official), /<key>Hour<\/key><integer>4<\/integer>/);
    assert.match(plistSchedule(official), /<key>Minute<\/key><integer>30<\/integer>/);
  }
});

test("deployment documentation leads with open data and retires portal schedules", () => {
  const readme = readDeploy("README.md");
  assert.match(readme, /consumer-portal schedules are retired/);
  assert.match(readme, /Remove existing portal launchd schedules/);
  assert.match(readme, /runs in `official` mode/);
  assert.match(readme, /Valuer-General PSI \(`-mode vg-nsw`\)/);
  assert.doesNotMatch(readme, /--remote-debugging-port|launchctl bootstrap[^\n]*housing-(?:agent|crawl|delta|full|property)/);
});

test("housing architecture documents only the collector's real resume-window variable", () => {
  const architecture = readFileSync(housingArchitecture, "utf8");
  assert.match(architecture, /CRAWL_LISTINGS_RESUME_WINDOW_H/);
  assert.doesNotMatch(architecture, /(?<!LISTINGS_)CRAWL_RESUME_WINDOW_H/);
});

test("housing architecture explains that implicit trace output stays outside the checkout", () => {
  const architecture = readFileSync(housingArchitecture, "utf8");
  assert.match(architecture, /CRAWL_TRACE=1[\s\S]*private[\s\S]*(?:OS )?temp/i);
  assert.match(architecture, /CRAWL_TRACE_DIR[\s\S]*explicit/i);
});

test("drain streams collector output before the round finishes", async () => {
  const root = mkdtempSync(join(tmpdir(), "housing-drain-stream-"));
  const fakeBin = makeFakeCollector(root);
  const log = join(root, "drain.log");

  const command = `source "$COMMON_SCRIPT"; BIN="$FAKE_BIN"; LOG="$FAKE_LOG"; CRAWL_DRAIN_MAX_ROUNDS=1; hc_drain_until_empty`;
  const child = spawn("/bin/bash", ["-c", command], {
    env: {
      ...process.env,
      COMMON_SCRIPT: commonScript,
      FAKE_BIN: fakeBin,
      FAKE_LOG: log,
      FAKE_FIRST_LINE: "collector started",
      FAKE_SIGNAL_FD3: "1",
      FAKE_WAIT_STDIN: "1",
      FAKE_SCENARIO: "stream",
      TMPDIR: root,
    },
    stdio: ["pipe", "pipe", "pipe", "pipe"],
  });
  const exitPromise = waitForExit(child);
  const markerPromise = new Promise((resolvePromise, reject) => {
    child.stdio[3].once("data", resolvePromise);
    child.stdio[3].once("error", reject);
  });

  await markerPromise;
  const streamedBeforeRelease = await waitForMatch(log, /collector started/);
  child.stdin.end("continue\n");
  const exit = await exitPromise;
  assert.equal(streamedBeforeRelease, true, "collector output was not logged while the round was still blocked");
  assert.deepEqual(exit, { code: 0, signal: null });
  assert.equal((readFileSync(log, "utf8").match(/collector started/g) ?? []).length, 1, "streamed lines must not be appended twice");
  assert.deepEqual(readdirSync(root).filter((file) => file.startsWith("shorted-housing-drain.")), []);
});

test("drain preserves rc=3 and stable processed/empty contracts", () => {
  // With retries disabled, rc=3 propagates on the first re-warm — the original
  // contract, unchanged.
  const rc3 = runDrain({ scenario: "rc3", rewarmRetries: "0" });
  assert.equal(rc3.status, 3, rc3.stderr);
  assert.equal(rc3.count, 1);
  assert.deepEqual(rc3.captures, []);

  // With a budget, the drain retries in-run rather than handing the rest of the
  // work back to a schedule that next fires tomorrow — but the budget is
  // bounded and the exit code it eventually reports is still 3, so the health
  // record and the freshness alarm keep their meaning.
  const rc3Retried = runDrain({ scenario: "rc3", maxRounds: "10", rewarmRetries: "2" });
  assert.equal(rc3Retried.status, 3, rc3Retried.stderr);
  assert.equal(rc3Retried.count, 3, "expected 1 attempt + 2 retries");
  assert.match(rc3Retried.log, /retry budget is spent/);

  const drained = runDrain({ scenario: "drain_then_empty" });
  assert.equal(drained.status, 0, drained.stderr);
  assert.equal(drained.count, 2);
  assert.match(drained.log, /queue empty after 2 round\(s\)/);
  assert.deepEqual(drained.captures, []);

  const zero = runDrain({ scenario: "zero" });
  assert.equal(zero.status, 0, zero.stderr);
  assert.equal(zero.count, 1);
  assert.match(zero.log, /0 processed and queue not reported empty/);
  assert.deepEqual(zero.captures, []);
});

test("the council status reports a verified Cloud Run target without emitting its request body", () => {
  const uri = "https://australia-southeast2-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/rosy-clover-477102-t5/jobs/house-price-collector:run";
  const args = ["-mode", "council-regional-backup"];
  const target = (override, url = uri) => ({
    httpMethod: "POST",
    uri: url,
    body: Buffer.from(JSON.stringify({ overrides: { container_overrides: [override] } })).toString("base64"),
  });
  const targets = [
    target({ args }), target({ args: ["-mode", "all"] }), target({ args }, uri + "-other"),
    target({ args, env: [{ name: "EXTRA", value: "fixture" }] }), { ...target({ args }), body: "%" },
  ];
  const program = `
import json, runpy, subprocess, sys
from unittest.mock import patch
fn = runpy.run_path(sys.argv[1])["cloud_schedules"]
out = []
for target in json.load(sys.stdin):
    row = {"name": "jobs/house-price-collector-council-regional-backup", "state": "ENABLED", "httpTarget": target}
    with patch("subprocess.run", return_value=subprocess.CompletedProcess([], 0, json.dumps([row]))):
        out.append(fn())
print(json.dumps(out))
`;
  const run = spawnSync("python3", ["-c", program, join(deployDir, "housing-worker-status.py")], {
    encoding: "utf8", input: JSON.stringify(targets),
  });
  assert.equal(run.status, 0, run.stderr);
  const results = JSON.parse(run.stdout);
  assert.deepEqual(results.map((r) => r.cloud_council_backup.target_verified), [true, false, false, false, false]);
  assert.deepEqual(results[0].cloud_scheduler, { error: "scheduler_missing" });
  assert.doesNotMatch(run.stdout, /httpTarget|fixture|container_overrides/);
});
