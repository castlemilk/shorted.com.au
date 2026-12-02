import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pageScenarios } from "./release-smoke-checks.mjs";

const CHECKS = new Set([
  "setup", "navigation", "api_edge", "sitemap", "firebase_bootstrap",
  ...pageScenarios.map(({ path }) => `page:${path}`),
]);
const MAX_HTTP_STATUSES = 24;

export function createReleaseSmokeEvidence(path) {
  const checks = [];

  return {
    async check(id, run) {
      if (!CHECKS.has(id) || checks.some((check) => check.id === id)) {
        throw new Error("duplicate or unknown smoke check");
      }
      const started = performance.now();
      const httpStatuses = [];
      const recordStatus = (status) => {
        if (httpStatuses.length < MAX_HTTP_STATUSES &&
            Number.isInteger(status) && status >= 100 && status <= 599) {
          httpStatuses.push(status);
        }
      };
      let passed = false;

      try {
        await run(recordStatus);
        passed = true;
      } finally {
        checks.push({
          id,
          outcome: passed ? "passed" : "failed",
          elapsed_ms: Math.round(performance.now() - started),
          http_statuses: httpStatuses,
        });
        if (path) saveEvidence(path, checks);
      }
    },
  };
}

function saveEvidence(path, checks) {
  const temp = `${path}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(temp, JSON.stringify({ schema_version: 1, checks }) + "\n");
    renameSync(temp, path);
  } catch {
    // A diagnostics write must leave the smoke check's own outcome intact.
    console.warn("::warning::could not save release smoke evidence");
    try { rmSync(temp, { force: true }); } catch { /* Keep the check outcome. */ }
  }
}

export function recordApiStatuses(api, recordStatus) {
  return {
    async get(...args) {
      const response = await api.get(...args);
      recordStatus(response.status());
      return response;
    },
    async post(...args) {
      const response = await api.post(...args);
      recordStatus(response.status());
      return response;
    },
  };
}
