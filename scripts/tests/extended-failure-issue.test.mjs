import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";

const yaml = readFileSync(new URL("../../.github/actions/extended-failure-issue/action.yml", import.meta.url), "utf8");
// Execute the github-script bodies shipped in the action, with a fake Issues API.
const scripts = [...yaml.matchAll(/^        script: \|\n((?:^          .*\n)+)/gm)]
  .map(([, script]) => script);
assert.equal(scripts.length, 2);

const repository = { owner: "castlemilk", repo: "shorted.com.au" };
const baseUrl = "https://github.com/castlemilk/shorted.com.au";
const sha = "527c166c37a2ffab103fb8ebf6c709b75f0dbd45";
const now = "2026-11-30T16:19:24.173Z";

async function invoke(script, { translated = false, open = false } = {}) {
  const calls = [];
  const issues = Object.fromEntries(
    ["listForRepo", "createComment", "createLabel", "create", "update"].map((method) => [
      method,
      async (params) => {
        calls.push({ method, ...params });
        if (method === "listForRepo") return { data: open ? [{ number: 1011 }] : [] };
        return { data: { number: 1011 } };
      },
    ]),
  );
  await runInNewContext(`(async () => { ${scripts[script]} })()`, {
    github: { rest: { issues } },
    context: { repo: repository },
    core: { info: () => {} },
    Date: class extends Date {
      constructor() { super(now); }
    },
    process: { env: {
      SUITE: "integration",
      GITHUB_RUN_ID: translated ? "34827547361506" : "987654321",
      GITHUB_SERVER_URL: "https://github.com",
      GITHUB_REPOSITORY: "castlemilk/shorted.com.au",
      GITHUB_SHA: sha,
      GITHUB_JOB: "extended-integration",
      GITHUB_WORKFLOW: "Go quality",
      ...(translated ? { CUTTLEFISH: "true" } : {}),
    } },
  });
  assert.deepEqual(calls[0], {
    method: "listForRepo", ...repository, state: "open", labels: "ci-extended-integration", per_page: 1,
  });
  return calls.slice(1);
}

test("a translated failure creates one issue with commit checks and traceable context", async () => {
  const calls = await invoke(0, { translated: true });
  assert.deepEqual(calls.map(({ method }) => method), ["createLabel", "create"]);
  const [, { body, labels }] = calls;
  assert.deepEqual([...labels], ["ci-extended-integration"]);
  assert.match(body, /extended-integration.*Go quality/);
  assert.ok(body.includes(now));
  assert.ok(body.includes(`Commit checks: ${baseUrl}/commit/${sha}/checks`));
  assert.match(body, /check the job name and time/i);
  assert.match(body, /before the test suite started/i);
  assert.doesNotMatch(body, /actions\/runs|app\.cuttlefish\.sh/);
});

test("a GitHub Actions failure adds the genuine run URL to the existing issue", async () => {
  const calls = await invoke(0, { open: true });
  assert.deepEqual(calls.map(({ method }) => method), ["createComment"]);
  assert.equal(calls[0].issue_number, 1011);
  assert.ok(calls[0].body.includes(`GitHub Actions run: ${baseUrl}/actions/runs/987654321`));
  assert.doesNotMatch(calls[0].body, /Commit checks/);
});

test("a green job explains recovery and closes the existing issue", async () => {
  const calls = await invoke(1, { open: true });
  assert.deepEqual(calls.map(({ method }) => method), ["createComment", "update"]);
  assert.match(calls[0].body, /job `extended-integration` completed successfully/i);
  assert.deepEqual(calls[1], { method: "update", ...repository, issue_number: 1011, state: "closed" });
});

test("a green job leaves no issue when there is nothing to close", async () => {
  assert.deepEqual(await invoke(1), []);
});
