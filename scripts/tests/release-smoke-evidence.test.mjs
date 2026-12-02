import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createReleaseSmokeEvidence, recordApiStatuses } from "../../web/e2e/helpers/release-smoke-evidence.mjs";

test("smoke evidence records fixed checks, timings and bounded numeric statuses only", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shorted-smoke-evidence-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "release-smoke-evidence.json");
  const report = createReleaseSmokeEvidence(path);
  await report.check("setup", async () => {});
  const unexpected = new Error("sensitive-token-from-auth-response");
  await assert.rejects(report.check("api_edge", async (recordStatus) => {
    const api = recordApiStatuses({
      get: async () => ({ status: () => 200, headers: () => ({ authorization: "sensitive-token" }) }),
      post: async () => ({ status: () => 503, text: async () => "<html>private</html>" }),
    }, recordStatus);
    await api.get("https://example.test/?private=query");
    await api.post("https://example.test/api", { headers: { authorization: "sensitive-token" } });
    recordStatus("sensitive-token");
    for (let i = 0; i < 100; i++) recordStatus(404);
    throw unexpected;
  }), (error) => error === unexpected);

  const text = readFileSync(path, "utf8");
  assert.doesNotMatch(text, /sensitive|example\.test|private|headers/);
  const { checks } = JSON.parse(text);
  assert.deepEqual(checks.map(({ id, outcome }) => ({ id, outcome })), [
    { id: "setup", outcome: "passed" },
    { id: "api_edge", outcome: "failed" },
  ]);
  assert.deepEqual(checks[1].http_statuses.slice(0, 2), [200, 503]);
  assert.equal(checks[1].http_statuses.length, 24);
  assert.ok(checks.every(({ elapsed_ms }) => Number.isInteger(elapsed_ms) && elapsed_ms >= 0));
  await assert.rejects(report.check("sensitive-token", async () => {}), /unknown smoke check/);
});

test("failure to save evidence preserves the original check failure", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shorted-smoke-evidence-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const report = createReleaseSmokeEvidence(dir);
  const failure = new Error("existing smoke failure");
  await assert.rejects(report.check("setup", async () => { throw failure; }), (error) => error === failure);
});
