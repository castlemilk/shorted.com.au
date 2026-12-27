import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const readWorkflow = (name) => YAML.parse(readFileSync(join(root, ".github/workflows", name), "utf8"));

test("go-quality only triggers on Go/integration paths and excludes pure JS edge-worker", () => {
  const wf = readWorkflow("go-quality.yml");
  for (const event of ["pull_request", "push"]) {
    const paths = wf.on[event]?.paths;
    assert.ok(Array.isArray(paths) && paths.length > 0, `go-quality.yml on.${event} must declare paths`);
    assert.ok(paths.includes("services/**"), `go-quality.yml on.${event} must include services/**`);
    assert.ok(
      paths.includes("!services/edge-worker/**"),
      `go-quality.yml on.${event} must exclude !services/edge-worker/**`,
    );
    assert.ok(
      paths.indexOf("!services/edge-worker/**") > paths.indexOf("services/**"),
      "negative path filter must follow services/**",
    );
  }
  assert.ok("schedule" in wf.on, "nightly extended schedule must stay active");
  assert.ok("workflow_dispatch" in wf.on, "manual workflow_dispatch must stay active");
});

test("go-quality extended suites run nightly and on-demand, not on every push to main", () => {
  const wf = readWorkflow("go-quality.yml");
  for (const jobName of ["extended-race", "extended-collector-db", "extended-integration"]) {
    const job = wf.jobs[jobName];
    assert.ok(job, `missing job ${jobName}`);
    const cond = String(job.if ?? "");
    assert.match(cond, /github\.event_name == 'schedule'/);
    assert.match(cond, /github\.event_name == 'workflow_dispatch'/);
    assert.doesNotMatch(cond, /!=\s*'pull_request'/);
  }
});

test("stripe-testbench only triggers on billing/Stripe paths", () => {
  const wf = readWorkflow("stripe-testbench.yml");
  for (const event of ["pull_request", "push"]) {
    const paths = wf.on[event]?.paths;
    assert.ok(Array.isArray(paths) && paths.length > 0, `stripe-testbench.yml on.${event} must declare paths`);
    assert.ok(
      paths.some((p) => p.includes("stripe")),
      `stripe-testbench.yml on.${event} must scope to stripe/billing paths`,
    );
  }
  assert.ok("workflow_dispatch" in wf.on);
});

test("heavy web PR workflows exclude Dockerfile and markdown-only changes", () => {
  for (const file of ["perf-budget.yml", "storybook-tests.yml", "community-integration.yml"]) {
    const wf = readWorkflow(file);
    const paths = wf.on.pull_request?.paths ?? [];
    assert.ok(paths.includes("web/**"), `${file} must watch web/**`);
    for (const excluded of ["!web/Dockerfile", "!web/.dockerignore", "!web/**/*.md"]) {
      assert.ok(paths.includes(excluded), `${file} must exclude ${excluded}`);
      assert.ok(
        paths.indexOf(excluded) > paths.indexOf("web/**"),
        `${file}: ${excluded} must appear after web/**`,
      );
    }
  }
});

test("repo-hygiene runs edge-worker and DeepHost release unit tests", () => {
  const wf = readWorkflow("repo-hygiene.yml");
  const guard = wf.jobs["portal-content-provenance"];
  const step = guard.steps.find((s) => s.name === "Edge worker and DeepHost release contracts");
  assert.ok(step, "missing Edge worker and DeepHost release contracts step");
  assert.match(step.run, /services\/edge-worker\/\*\.test\.mjs/);
  assert.match(step.run, /scripts\/tests\/smoke-deephost-web\.test\.mjs/);
  assert.match(step.run, /scripts\/tests\/deephost-deploy-web\.test\.mjs/);
});

test("test and plan jobs leave the files no check reads out of their checkout", () => {
  // On 2026-12-24 a release stopped at "No space left on device" straight after checking out
  // the whole 1.25 GB tree. 0.94 GB of it is images, model weights and old CSVs.
  const tree = [
    "/*",
    "!/analysis/data/*",
    "/analysis/data/asx_company_metadata_basic.csv", // stock_matcher_test.go
    "!/bin/",
    "!/output/",
    "!/services/data/",
    "!/services/docker-credential-gcr",
    "!/services/enrichment-processor/mobile_sam.pt",
    "!/services/enrichment-processor/models/",
  ];
  for (const [file, names] of Object.entries({
    "community-integration.yml": ["community-integration"],
    "go-quality.yml": ["unit-tests", "extended-race", "extended-collector-db", "extended-integration"],
    "storybook-tests.yml": ["visual", "local-stack"],
    "terraform-deploy.yml": ["terraform-plan", "housing-contract-tests", "run-tests"],
  })) {
    const { jobs } = readWorkflow(file);
    for (const name of names) {
      const options = jobs[name].steps.find(({ uses }) => uses?.startsWith("actions/checkout@")).with;
      assert.equal(options.filter, "blob:none", `${file} ${name} still downloads the files it leaves out`);
      assert.equal(options["sparse-checkout-cone-mode"], false, `${file} ${name}: cone mode cannot leave a path out`);
      assert.deepEqual(options["sparse-checkout"].trim().split("\n"), tree, `${file} ${name}`);
    }
  }
});
