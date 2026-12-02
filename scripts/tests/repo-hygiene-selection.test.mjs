import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parse } from "yaml";

const root = fileURLToPath(new URL("../../", import.meta.url));
const workflow = parse(readFileSync(join(root, ".github/workflows/repo-hygiene.yml"), "utf8"));
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
const flags = {
  newsroom: "newsroom-tests",
  extractor: "report-extractor-tests",
  chart: "vke-jobs-chart",
  openapi: "openapi-drift",
};
const all = Object.keys(flags);

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, env: gitEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "shorted-hygiene-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  git(directory, "init", "--quiet", "--initial-branch=main");
  git(directory, "config", "user.name", "Hygiene Fixture");
  git(directory, "config", "user.email", "hygiene@example.test");
  git(directory, "config", "commit.gpgsign", "false");
  git(directory, "config", "uploadpack.allowReachableSHA1InWant", "true");
  git(directory, "config", "uploadpack.allowFilter", "true");
  function write(path, text = "initial fixture") {
    const file = join(directory, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  function commit() {
    git(directory, "add", "--all");
    git(directory, "commit", "--quiet", "-m", "Fixture");
    return git(directory, "rev-parse", "HEAD");
  }
  return { directory, write, commit };
}

function select(t, cwd, base, head, event = "pull_request") {
  const directory = mkdtempSync(join(tmpdir(), "shorted-hygiene-output-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const output = join(directory, "outputs");
  const result = spawnSync("bash", [join(root, "scripts/ci/select-repo-hygiene.sh")], {
    cwd,
    env: { ...gitEnv, GITHUB_OUTPUT: output, EVENT_NAME: event, BASE_SHA: base, HEAD_SHA: head },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return readFileSync(output, "utf8").trim().split("\n")
    .filter((line) => line.endsWith("=true")).map((line) => line.split("=")[0]);
}

for (const [path, expected] of [
  ["web/src/app/markets/page.tsx", []],
  ["services/report-extractor/requirements.txt", ["extractor"]],
  ["services/pkg/extractiontrust/testdata/results_titles.json", ["extractor"]],
  ["services/jobs/internal/jobs/ownership/notice.go", ["extractor"]],
  ["proto/shorts/v1alpha1/shorts.proto", ["openapi"]],
  ["deploy/kubernetes/jobs/chart/values.yaml", ["chart"]],
  ["terraform/environments/prod/metrics-routing.auto.tfvars", ["chart"]],
  ["scripts/take-writer/package-lock.json", ["newsroom"]],
  ["content/news/new take\nwith spaces.md", ["newsroom"]],
  ["web/package-lock.json", ["openapi"]],
  ["web/scripts/generate-api-markdown.mjs", ["openapi"]],
  ["api/schema/base.yaml", ["openapi"]],
  ["docs/mcp-admin.md", ["openapi"]],
  [".github/workflows/repo-hygiene.yml", all],
  ["scripts/ci/select-repo-hygiene.sh", all],
  [".github/actions/extended-failure-issue/action.yml", []],
  ["scripts/tests/extended-failure-issue.test.mjs", []],
  ["package.json", ["openapi"]],
  ["package-lock.json", ["openapi"]],
  ["scripts/generate-openapi-spec.mjs", ["openapi"]],
  ["services/gen/proto/go/shorts/v1alpha1/stock.pb.go", ["openapi"]],
  ["services/pkg/protovisibility/visibility.go", ["openapi"]],
  ["web/src/server/private-docs/private-api.md", ["openapi"]],
  [".node-version", all],
  [".github/workflows/terraform-deploy.yml", ["chart"]],
  ["docs/observability/flaggr-browser.md", []],
  ["output/article-covers/manifest.json", []],
  ["a/new-unmapped-directory/fixture", all],
]) {
  test("selects hygiene checks for " + JSON.stringify(path), (t) => {
    const { directory, write, commit } = fixture(t);
    write(path);
    const base = commit();
    write(path, "changed fixture");
    assert.deepEqual(select(t, directory, base, commit()), expected);
  });
}

test("the workflow admits changes to the OpenAPI generator and its root inputs", () => {
  const paths = workflow.on.pull_request.paths;
  for (const input of ["scripts/generate-openapi-spec.mjs", "package.json", "package-lock.json", "docs/mcp-admin.md"]) {
    assert.equal(paths.filter((path) => path === input).length, 1, input);
  }
});

test("the always-on hygiene guard admits and runs the extended issue action contract", () => {
  const action = ".github/actions/extended-failure-issue/action.yml";
  const contract = "scripts/tests/extended-failure-issue.test.mjs";
  const paths = workflow.on.pull_request.paths;
  assert.ok(paths.includes(action));
  assert.ok(paths.includes(contract));

  const guard = workflow.jobs["portal-content-provenance"];
  assert.equal(guard.if, undefined);
  const tooling = guard.steps.find(({ name }) => name === "Test repository hygiene tooling");
  assert.ok(tooling.run.split(/\s+/).includes(contract));
});

test("uses the PR merge base and the exact event head from a shallow checkout", (t) => {
  const { directory, write, commit } = fixture(t);
  write("web/initial.md");
  const ancestor = commit();
  write("proto/from-base-only.proto");
  const base = commit();
  git(directory, "switch", "--quiet", "-c", "pull-request", ancestor);
  write("services/report-extractor/requirements.txt");
  const eventHead = commit();
  write("web/package-lock.json");
  commit();

  const checkout = join(directory, "checkout");
  git(directory, "clone", "--quiet", "--depth=1", "--filter=blob:none", "file://" + directory, checkout);
  assert.equal(git(checkout, "rev-parse", "--is-shallow-repository"), "true");
  assert.deepEqual(select(t, checkout, base, eventHead), ["extractor"]);
  assert.equal(git(checkout, "rev-parse", "--is-shallow-repository"), "false");
});

test("includes the old and new sides of renames and includes deleted paths", (t) => {
  const { directory, write, commit } = fixture(t);
  const oldPath = "services/pkg/extractiontrust/testdata/shared data.json";
  const newPath = "content/news/renamed data.json";
  const deleted = "deploy/kubernetes/jobs/chart/values.yaml";
  write(oldPath);
  write(deleted);
  const base = commit();
  mkdirSync(dirname(join(directory, newPath)), { recursive: true });
  renameSync(join(directory, oldPath), join(directory, newPath));
  rmSync(join(directory, deleted));
  assert.deepEqual(select(t, directory, base, commit()), ["newsroom", "extractor", "chart"]);
});

test("manual dispatch, empty changes and unavailable comparisons run all checks", (t) => {
  const { directory, write, commit } = fixture(t);
  write("web/api.ts");
  const head = commit();
  assert.deepEqual(select(t, directory, "", "", "workflow_dispatch"), all);
  assert.deepEqual(select(t, directory, head, head), all);
  assert.deepEqual(select(t, directory, "f".repeat(40), head), all);
  assert.deepEqual(select(t, directory, "unavailable", head), all);
  const shallow = join(directory, "shallow");
  git(directory, "clone", "--quiet", "--depth=1", "file://" + directory, shallow);
  git(shallow, "remote", "remove", "origin");
  assert.deepEqual(select(t, shallow, "f".repeat(40), head), all);
});

test("workflow conditions fail open for missing outputs and skip only explicitly unselected jobs", () => {
  const jobs = workflow.jobs;
  assert.equal(jobs["portal-content-provenance"].if, undefined);
  for (const [flag, jobName] of Object.entries(flags)) {
    const job = jobs[jobName];
    assert.equal(job.needs, "select-checks");
    assert.equal(job.if, "always() && needs.select-checks.result != 'cancelled' && needs.select-checks.outputs." + flag + " != 'false'");
  }
});

test("the stable gate needs a runner only to fail a missing or unsuccessful required check", () => {
  const gate = workflow.jobs["repository-hygiene"];
  assert.equal(gate.name, "Repository Hygiene Gate");
  assert.deepEqual(gate.needs, ["select-checks", "newsroom-tests", "portal-content-provenance",
    "report-extractor-tests", "vke-jobs-chart", "openapi-drift"]);
  assert.match(gate.if, /^always\(\) &&/);
  const condition = gate.if.replace(/\bneeds\.([\w-]+)\./g, 'needs["$1"].');
  const willFail = new Function("needs", "always", `return (${condition});`);
  const selected = { newsroom: "false", extractor: "true", chart: "false", openapi: "false" };
  const passing = {
    "select-checks": { result: "success", outputs: selected },
    "portal-content-provenance": { result: "success" },
    "newsroom-tests": { result: "skipped" },
    "report-extractor-tests": { result: "success" },
    "vke-jobs-chart": { result: "skipped" },
    "openapi-drift": { result: "skipped" },
  };
  assert.equal(willFail(passing, () => true), false);
  for (const failure of [
    { "portal-content-provenance": { result: "failure" } },
    { "report-extractor-tests": { result: "failure" } },
    { "report-extractor-tests": { result: "skipped" } },
    { "report-extractor-tests": { result: "cancelled" } },
    { "openapi-drift": { result: "failure" } },
    { "select-checks": { result: "success", outputs: { ...selected, chart: "" } } },
    { "select-checks": { result: "failure", outputs: selected } },
  ]) {
    assert.equal(willFail({ ...passing, ...failure }, () => true), true, JSON.stringify(failure));
  }
  const [step] = gate.steps;
  assert.equal(spawnSync("bash", ["-c", step.run]).status, 1);
});
