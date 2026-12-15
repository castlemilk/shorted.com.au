import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const up = readFileSync(
  new URL("./000165_smart_money_alert_conditions.up.sql", import.meta.url),
  "utf8",
);
const workflow = readFileSync(
  new URL("../../.github/workflows/terraform-deploy.yml", import.meta.url),
  "utf8",
);

test("000165 runs inside a single transaction with lock_timeout", () => {
  assert.match(up, /^BEGIN;/m);
  assert.match(up, /SET LOCAL lock_timeout = '15s';/);
  assert.match(up, /^COMMIT;/m);
});

test("000165 guards the constraint swap on pg_get_constraintdef for zero-lock replay", () => {
  assert.match(up, /pg_get_constraintdef\(c\.oid\)/);
  assert.match(up, /position\('director_trade' in def\) = 0/);
  assert.match(up, /position\('substantial_holder' in def\) = 0/);
});

test("000165 admits all five alert monitor conditions", () => {
  for (const cond of [
    "short_interest_above",
    "short_interest_rises",
    "new_top_ten_entry",
    "director_trade",
    "substantial_holder",
  ]) {
    assert.match(up, new RegExp(`'${cond}'`), `missing condition ${cond}`);
  }
});

test("000165 is allowlisted after 000074 and before 000138 in terraform-deploy.yml", () => {
  const idx074 = workflow.indexOf("-f /migrations/000074_add_alert_monitors.up.sql");
  const idx165 = workflow.indexOf("-f /migrations/000165_smart_money_alert_conditions.up.sql");
  const idx138 = workflow.indexOf("-f /migrations/000138_harden_data_api_grants.up.sql");
  assert.ok(idx074 > 0 && idx165 > 0 && idx138 > 0);
  assert.ok(idx074 < idx165);
  assert.ok(idx165 < idx138);
});
