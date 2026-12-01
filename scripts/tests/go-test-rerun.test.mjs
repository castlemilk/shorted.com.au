import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

test("the wrapper reruns only the failed packages, without the test cache, and fails on a second failure", () => {
  const sh = read("scripts/ci/go-test-rerun.sh");
  assert.match(sh, /grep -E '\^FAIL\[\[:space:\]\]\+\[\^\[:space:\]\]\+' "\$out"/, "the failed packages come from go test's FAIL lines");
  assert.match(sh, /go test -count=1 "\$\{rerun\[@\]\}" \$failed/, "the rerun is -count=1 over the failed packages only");
  assert.match(sh, /::warning::go test: the rerun passed/);
  assert.match(sh, /::error::go test: failed on both runs/);
  assert.match(sh, /^exit 1$/m);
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
