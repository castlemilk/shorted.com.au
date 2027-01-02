import assert from "node:assert/strict";
import test from "node:test";
import { evaluateReport } from "./data-freshness-sentinel.mjs";

test("evaluateReport passes when all datasets are ok or optional awaiting data", () => {
  const res = evaluateReport({
    status: "degraded",
    datasets: [
      { dataset: "shorts", row_count: 2337880, latest_date: "2026-12-23", age_days: 10, sla_days: 12, optional: false, status: "ok" },
      { dataset: "commonwealth_grants", row_count: 0, latest_date: "", age_days: null, sla_days: 14, optional: true, status: "stale" },
    ],
    anomalies: [],
  });
  assert.equal(res.ok, true);
  assert.equal(res.failures.length, 0);
  assert.match(res.lines[0], /^OK\tshorts\t/);
  assert.match(res.lines[1], /^WARN\tcommonwealth_grants\tawaiting-data:/);
});

test("evaluateReport fails on critical or missing datasets and active anomalies", () => {
  const res = evaluateReport({
    status: "critical",
    datasets: [
      { dataset: "stock_signals", row_count: 2042, latest_date: "2026-06-19", age_days: 197, sla_days: 14, optional: false, status: "critical" },
      { dataset: "weekly_reports", row_count: 0, latest_date: "", age_days: null, sla_days: 12, optional: false, status: "missing" },
    ],
    anomalies: [
      { anomaly: "director_trades future dates (> +7d)", count: 2, sample: "2205-04-10" },
    ],
  });
  assert.equal(res.ok, false);
  assert.equal(res.failures.length, 3);
  assert.match(res.lines[0], /^FAIL\tstock_signals\tcritical:/);
  assert.match(res.lines[1], /^FAIL\tweekly_reports\tmissing:/);
  assert.match(res.lines[2], /^FAIL\tanomaly:director_trades/);
});

test("evaluateReport fails on invalid payload", () => {
  const res = evaluateReport(null);
  assert.equal(res.ok, false);
  assert.match(res.lines[0], /^FAIL\tpayload\t/);
});
