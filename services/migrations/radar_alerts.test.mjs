import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const up = readFileSync(
  new URL("./000174_radar_alert_conditions.up.sql", import.meta.url),
  "utf8",
);
const workflow = readFileSync(
  new URL("../../.github/workflows/terraform-deploy.yml", import.meta.url),
  "utf8",
);

test("000174 runs inside a single transaction with short lock_timeout", () => {
  assert.match(up, /^BEGIN;/m);
  assert.match(up, /SET LOCAL lock_timeout = '5s';/);
  assert.match(up, /^COMMIT;/m);
});

test("000174 guards the constraint swap on pg_get_constraintdef for zero-lock replay", () => {
  assert.match(up, /pg_get_constraintdef\(c\.oid\)/);
  for (const cond of [
    "director_trade",
    "substantial_holder",
    "capital_raising",
    "gross_short_spike",
    "cash_runway_below",
  ]) {
    assert.match(up, new RegExp(`position\\('${cond}' in def\\) = 0`), cond);
  }
});

test("000174 admits all eight alert monitor conditions", () => {
  for (const cond of [
    "short_interest_above",
    "short_interest_rises",
    "new_top_ten_entry",
    "director_trade",
    "substantial_holder",
    "capital_raising",
    "gross_short_spike",
    "cash_runway_below",
  ]) {
    assert.match(up, new RegExp(`'${cond}'`), `missing condition ${cond}`);
  }
});

test("000174 grants least-privilege SELECT and RLS policies to shorted_job_alerts and shorted_job_alerts_replay", () => {
  for (const role of ["shorted_job_alerts", "shorted_job_alerts_replay"]) {
    assert.match(up, new RegExp(`rolname = '${role}'`), role);
    for (const table of [
      "director_trades",
      "substantial_holder_notices",
      "asx_announcements",
      "asx_gross_short_sales",
      "appendix_cash_runway",
    ]) {
      assert.match(
        up,
        new RegExp(`GRANT SELECT ON TABLE public\\.${table} TO ${role};`),
        `${role} grant on ${table}`,
      );
    }
  }
});

test("000174 is allowlisted after 000173 and before 000138 in terraform-deploy.yml", () => {
  const idx173 = workflow.indexOf("-f /migrations/000173_grant_shorted_api_runtime_parliament_v2.up.sql");
  const idx174 = workflow.indexOf("-f /migrations/000174_radar_alert_conditions.up.sql");
  const idx138 = workflow.indexOf("-f /migrations/000138_harden_data_api_grants.up.sql");
  assert.ok(idx173 > 0 && idx174 > 0 && idx138 > 0);
  assert.ok(idx173 < idx174);
  assert.ok(idx174 < idx138);
});
