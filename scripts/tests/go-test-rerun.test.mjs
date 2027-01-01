import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import YAML from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const step = (workflow, job, name) => {
  const j = YAML.parse(read(workflow)).jobs[job];
  assert.ok(j, `${workflow}: job ${job} missing`);
  const s = j.steps.find((x) => x.name === name);
  assert.ok(s, `${workflow}: step "${name}" missing in ${job}`);
  return s;
};

// Four deploy-gating runs over 2026-11-05 and 06 failed on four different collector
// tests, each green locally and on the runs before and after. A package that fails is
// run once more on its own; a flake passes with a warning naming its tests, and a
// regression fails twice.
test("the Go unit-test steps run through the rerun wrapper", () => {
  const services = step(".github/workflows/go-quality.yml", "unit-tests", "services module");
  assert.equal(services["working-directory"], "services");
  assert.match(services.run, /^\.\.\/scripts\/ci\/go-test-rerun\.sh \.\/\.\.\. -short$/);
  const jobs = step(".github/workflows/go-quality.yml", "unit-tests", "services/jobs module");
  assert.equal(jobs["working-directory"], "services/jobs");
  assert.match(jobs.run, /^\.\.\/\.\.\/scripts\/ci\/go-test-rerun\.sh \.\/\.\.\. -short$/);
  const gate = step(".github/workflows/terraform-deploy.yml", "run-tests", "Run services unit tests (gates the deploy)");
  assert.equal(gate["working-directory"], "services");
  assert.ok(gate.run.split("\n").includes(services.run));
  assert.equal(gate.env.GOWORK, services.env.GOWORK);
  assert.equal(gate.env.GOPRIVATE, services.env.GOPRIVATE);
  for (const [unit, name] of [[services, "services"], [jobs, "jobs"], [gate, "services"]]) {
    assert.equal(unit.env.GO_TEST_REPORT, "${{ runner.temp }}/shorted-go-test-results/" + name + ".json");
  }
  const qualityUpload = step(".github/workflows/go-quality.yml", "unit-tests", "Upload Go attempt reports");
  const releaseUpload = step(".github/workflows/terraform-deploy.yml", "run-tests", "Upload Go attempt reports");
  assert.equal(qualityUpload.with.path, "${{ runner.temp }}/shorted-go-test-results/*.json");
  assert.equal(releaseUpload.with.path, "${{ runner.temp }}/shorted-go-test-results/services.json");
  for (const [upload, ids] of [[qualityUpload, ["go-services", "go-jobs"]], [releaseUpload, ["services-unit"]]]) {
    assert.equal(upload.with["if-no-files-found"], "warn");
    assert.equal(upload["continue-on-error"], true);
    const expr = upload.if.trim().slice(3, -2).replace(/steps\.([\w-]+)\./g, 'steps["$1"].');
    const evaluate = new Function("steps", "cancelled", "return (" + expr + ");");
    const skipped = Object.fromEntries(ids.map((id) => [id, { outcome: "skipped" }]));
    assert.equal(evaluate(skipped, () => false), false);
    for (const id of ids) {
      for (const outcome of ["success", "failure"]) {
        const ran = { ...skipped, [id]: { outcome } };
        assert.equal(evaluate(ran, () => false), true);
        assert.equal(evaluate(ran, () => true), false);
      }
    }
  }
});

test("the services tests install the pinned archive protobuf tools", () => {
  for (const [workflow, jobName, servicesName] of [
    [".github/workflows/go-quality.yml", "unit-tests", "services module"],
    [".github/workflows/terraform-deploy.yml", "run-tests", "Run services unit tests (gates the deploy)"],
  ]) {
    const job = YAML.parse(read(workflow)).jobs[jobName];
    const install = step(workflow, jobName, "Install archive protobuf tools");
    const services = step(workflow, jobName, servicesName);
    assert.equal(install.env.GOBIN, "${{ runner.temp }}/archive-proto-bin");
    assert.equal(install.env.GOWORK, "off");
    assert.match(install.run, /go install github\.com\/bufbuild\/buf\/cmd\/buf@v1\.64\.0/);
    assert.match(install.run, /go install google\.golang\.org\/protobuf\/cmd\/protoc-gen-go@v1\.36\.12/);
    assert.match(install.run, /echo "\$GOBIN" >> "\$GITHUB_PATH"/);
    const installIndex = job.steps.findIndex(({ name }) => name === install.name);
    const servicesIndex = job.steps.findIndex(({ name }) => name === services.name);
    assert.ok(
      installIndex >= 0 && installIndex < servicesIndex,
      `${workflow}: the archive generators must be on PATH before the services tests`,
    );
  }
});

test("main pushes exercise services once with PR, nightly and manual quality checks preserved", () => {
  const quality = YAML.parse(read(".github/workflows/go-quality.yml"));
  const deploy = YAML.parse(read(".github/workflows/terraform-deploy.yml"));
  const qualityJob = quality.jobs["unit-tests"];
  const deployJob = deploy.jobs["run-tests"];
  assert.equal(qualityJob.name, "Go unit tests");
  assert.deepEqual(quality.on.push.branches, ["main"]);
  assert.deepEqual(deploy.on.push.branches, ["main"]);
  assert.ok("schedule" in quality.on);
  assert.ok("workflow_dispatch" in quality.on);
  assert.equal(deployJob.needs, "determine-environment");
  assert.equal(qualityJob.needs, undefined);
  const services = qualityJob.steps.find(({ name }) => name === "services module");
  const summary = qualityJob.steps.find(({ name }) => name === "Record the authoritative services check for main");
  const evalCondition = (definition, github) => new Function("github", "return (" + definition.if + ");")(github);
  const cases = [
    ["push", "refs/heads/main", false, true, true],
    ["pull_request", "refs/pull/10/merge", true, false, false],
    ["schedule", "refs/heads/main", true, false, false],
    ["workflow_dispatch", "refs/heads/main", true, false, true],
    ["release", "refs/tags/v1.2.3", false, false, true],
  ];
  for (const [event_name, ref, qualityServices, mainSummary, deployServices] of cases) {
    const event = { event_name, ref };
    assert.equal(event_name in quality.on && evalCondition(services, event), qualityServices, event_name);
    assert.equal(evalCondition(summary, event), mainSummary, event_name);
    assert.equal(event_name in deploy.on && evalCondition(deployJob, event), deployServices, event_name);
  }
  assert.match(summary.run, /run-tests/);
  assert.match(summary.run, /GITHUB_SHA/);
  for (const name of ["Integration image prefetch tests", "go.mod and go.sum are tidy", "services/jobs module"]) {
    assert.equal(qualityJob.steps.find((step) => step.name === name).if, undefined);
  }
});

test("the deploy receipts only a passing services suite at the exact checkout", (t) => {
  const workflow = YAML.parse(read(".github/workflows/terraform-deploy.yml"));
  const job = workflow.jobs["run-tests"];
  const checkout = job.steps.find(({ uses }) => uses?.startsWith("actions/checkout"));
  const service = job.steps.find(({ id }) => id === "services-unit");
  assert.equal(checkout.with.ref, "${{ needs.determine-environment.outputs.commit-sha }}");
  assert.equal(service.env.EXPECTED_SHA, checkout.with.ref);
  assert.equal(job.outputs["services-tested-sha"], "${{ steps.services-unit.outputs.tested-sha }}");
  assert.equal(service.if, undefined);
  assert.equal(service["continue-on-error"], undefined);
  const directory = mkdtempSync(join(tmpdir(), "shorted-services-result-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(join(directory, "scripts/ci"), { recursive: true });
  mkdirSync(join(directory, "services"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  const git = (...args) => execFileSync("git", args, { cwd: directory, env, encoding: "utf8" }).trim();
  git("init", "--quiet");
  git("-c", "user.name=CI Fixture", "-c", "user.email=ci@example.test", "-c", "commit.gpgsign=false",
    "commit", "--quiet", "--allow-empty", "-m", "Fixture");
  const sha = git("rev-parse", "HEAD");
  writeFileSync(join(directory, "scripts/ci/go-test-rerun.sh"), [
    "#!/usr/bin/env bash",
    'printf "%s\\n" "$@" > "$INVOCATION"',
    'exit "$TEST_EXIT"',
  ].join("\n"), { mode: 0o755 });
  for (const [expected, exit, status, ran] of [
    [sha, "0", 0, true], [sha, "1", 1, true], ["b".repeat(40), "0", 1, false], ["", "0", 1, false],
  ]) {
    const result = join(directory, "result");
    const invocation = join(directory, "invocation");
    writeFileSync(result, "");
    writeFileSync(invocation, "");
    const proc = spawnSync("bash", ["-c", service.run], {
      cwd: join(directory, "services"), encoding: "utf8",
      env: {
        ...env, GITHUB_OUTPUT: result, INVOCATION: invocation, EXPECTED_SHA: expected, TEST_EXIT: exit,
      },
    });
    assert.equal(proc.status, status, proc.stdout + proc.stderr);
    assert.equal(readFileSync(result, "utf8"), status === 0 ? "tested-sha=" + sha + "\n" : "");
    assert.equal(readFileSync(invocation, "utf8"), ran ? "./...\n-short\n" : "");
  }
});

function goFixture(t, scenario) {
  const directory = mkdtempSync(join(tmpdir(), "shorted-go-retry-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const go = join(directory, "go");
  writeFileSync(go, `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const retry = args.includes("-count=1");
fs.appendFileSync("calls", JSON.stringify(args) + "\\n");
const emit = (record) => fs.writeSync(1, JSON.stringify(record) + "\\n");
const pkg = retry && process.env.SCENARIO === "wrong-package"
  ? "example.test/other" : "example.test/collector";
const event = (Action, fields = {}) => emit({Package: pkg, Action, ...fields});
event("start");
if (process.env.SCENARIO === "missing-terminal") process.exit(0);
if (process.env.SCENARIO === "malformed" || (retry && process.env.SCENARIO === "bad-retry")) {
  console.log("oops: this is not Go JSON");
  process.exit(0);
}
if (process.env.SCENARIO === "compile") {
  emit({Action: "build-fail", ImportPath: pkg});
  event("fail", {Elapsed: 0, FailedBuild: pkg});
  process.exit(1);
}
if (process.env.SCENARIO === "partial-signal" || process.env.SCENARIO === "partial-abnormal") {
  event("fail", {Elapsed: 0.1});
  if (process.env.SCENARIO === "partial-signal") process.kill(process.pid, "SIGTERM");
  else process.exit(2);
}
if (process.env.SCENARIO === "case-fail-package-pass" ||
    (retry && process.env.SCENARIO === "retry-subtest-fail-package-pass")) {
  const onlySubtest = process.env.SCENARIO === "retry-subtest-fail-package-pass";
  event("fail", {Test: onlySubtest ? "TestFlaky/private-fixture-name" : "TestFlaky", Elapsed: 0.1});
  event("pass", {Elapsed: 0.2});
  process.exit(0);
}
const outcome = process.env.SCENARIO === "pass-first" ||
  (retry && process.env.SCENARIO !== "repeat") ? "pass" : "fail";
event("run", {Test: "TestFlaky"});
event("output", {Test: "TestFlaky", Output: "AUTH_TOKEN=fixture-never-in-report\\n"});
event(outcome, {Test: "TestFlaky/fixture-should-not-be-in-report", Elapsed: 0.1});
event(outcome, {Test: "TestFlaky", Elapsed: 0.25});
event(outcome, {Elapsed: 0.3});
if (!retry) {
  emit({Action: "start", Package: "example.test/other"});
  emit({Action: "skip", Package: "example.test/other", Elapsed: 0});
}
process.exit(outcome === "fail" ? 1 : 0);
`);
  chmodSync(go, 0o755);
  const file = join(directory, "go-report.json");
  const run = spawnSync("bash", [join(root, "scripts/ci/go-test-rerun.sh"), "./...", "-short"], {
    cwd: directory,
    encoding: "utf8",
    env: { ...process.env, PATH: directory + ":" + process.env.PATH, GO_TEST_REPORT: file, SCENARIO: scenario },
  });
  const text = readFileSync(file, "utf8");
  assert.doesNotMatch(text, /AUTH_TOKEN|fixture-never-in-report|private-fixture-name/);
  return {
    run,
    report: JSON.parse(text),
    calls: readFileSync(join(directory, "calls"), "utf8").trim().split("\n").map(JSON.parse),
  };
}

test("retry runs only the failed packages and preserves the first failed case", (t) => {
  const { run, report, calls } = goFixture(t, "flake");
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(calls, [
    ["test", "-json", "./...", "-short"],
    ["test", "-json", "-count=1", "-short", "example.test/collector"],
  ]);
  assert.equal(report.outcome, "passed_after_retry");
  assert.deepEqual(report.attempts.map(({ exit_code }) => exit_code), [1, 0]);
  assert.deepEqual(report.attempts[0].cases.find(({ name }) => name === "TestFlaky"), {
    package: "example.test/collector", name: "TestFlaky", outcome: "fail", elapsed_seconds: 0.25,
  });
  assert.match(run.stdout, /rerun passed/);
});

test("first-pass success is reported without a retry", (t) => {
  const { run, report, calls } = goFixture(t, "pass-first");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(report.outcome, "passed");
  assert.equal(calls.length, 1);
  assert.equal(report.attempts[0].exit_code, 0);
});

test("a repeated failure remains fatal", (t) => {
  const { run, report } = goFixture(t, "repeat");
  assert.equal(run.status, 1, run.stderr);
  assert.equal(report.outcome, "failed_after_retry");
  assert.deepEqual(report.attempts.map(({ exit_code }) => exit_code), [1, 1]);
});

test("a build failure is reported and is never retried", (t) => {
  const { run, report, calls } = goFixture(t, "compile");
  assert.equal(run.status, 1, run.stderr);
  assert.equal(calls.length, 1);
  assert.equal(report.outcome, "build_failed");
});

test("an invalid Go report cannot turn either attempt green", (t) => {
  for (const scenario of ["malformed", "missing-terminal", "bad-retry", "wrong-package",
    "case-fail-package-pass", "retry-subtest-fail-package-pass"]) {
    const { run, report } = goFixture(t, scenario);
    assert.equal(run.status, 1, scenario);
    assert.equal(report.outcome, "invalid_report", scenario);
    assert.ok(report.attempts.at(-1).report_error, scenario);
  }
});

test("an abnormal Go exit never retries a partial stream with a package failure", (t) => {
  for (const scenario of ["partial-signal", "partial-abnormal"]) {
    const { run, report, calls } = goFixture(t, scenario);
    assert.equal(run.status, 1, scenario);
    assert.equal(report.outcome, "invalid_report", scenario);
    assert.equal(report.attempts[0].report_error, "Go test exited abnormally", scenario);
    assert.equal(calls.length, 1, scenario);
  }
});

// A failed Terraform apply may already have changed resources. Unlike an image
// push, it must not be retried automatically or replaced with an uninspected plan.
// dnssec-saved-plan.test.mjs also executes failure and tampering negative controls.
test("Terraform applies the inspected saved plan once without automatic retry", () => {
  const apply = step(".github/workflows/terraform-deploy.yml", "terraform-apply", "Terraform Apply");
  assert.match(apply.run, /python3 "\$GITHUB_WORKSPACE\/scripts\/ci\/check-dnssec-plan\.py"/);
  const calls = apply.run.split("\n").filter((line) => /^\s*terraform apply\b/.test(line));
  assert.deepEqual(calls.map((line) => line.trim()), ['terraform apply -input=false "$plan_dir/release.tfplan"']);
  assert.doesNotMatch(apply.run, /apply\(\)|if apply|sleep 60|-auto-approve/);
});
