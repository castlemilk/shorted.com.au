// node --test terraform/modules/shorts-api/housing-crawl-status.test.mjs
// Source-only contract: the API and collector must use one positive whole-hour
// freshness TTL. No providers, credentials, plan or apply are involved.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const main = readFileSync(join(here, "main.tf"), "utf8");
const variables = readFileSync(join(here, "variables.tf"), "utf8");
const collectorMain = readFileSync(join(repoRoot, "terraform/modules/house-price-collector/main.tf"), "utf8");
const collectorVariables = readFileSync(join(repoRoot, "terraform/modules/house-price-collector/variables.tf"), "utf8");
const prodMain = readFileSync(join(repoRoot, "terraform/environments/prod/main.tf"), "utf8");

function block(source, header) {
  const start = source.indexOf(header);
  assert.notEqual(start, -1, `${header} not found`);
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated block: ${header}`);
}

function assertTTLVariable(source, moduleName) {
  const variable = block(source, 'variable "crawl_delta_ttl_hours"');
  assert.match(variable, /type\s*=\s*number/, `${moduleName} TTL must be numeric`);
  assert.match(variable, /default\s*=\s*24\b/, `${moduleName} TTL must default to 24 hours`);
  assert.match(variable, /var\.crawl_delta_ttl_hours\s*>\s*0/, `${moduleName} must reject zero and negative TTLs`);
  assert.match(
    variable,
    /floor\(var\.crawl_delta_ttl_hours\)\s*==\s*var\.crawl_delta_ttl_hours/,
    `${moduleName} must reject fractional hours`,
  );
}

test("both deployments accept the same validated positive whole-hour TTL input", () => {
  assertTTLVariable(variables, "shorts-api");
  assertTTLVariable(collectorVariables, "house-price-collector");
});

test("prod supplies one shared local to both modules", () => {
  const definitions = prodMain.match(/^\s*crawl_delta_ttl_hours\s*=\s*24\b/gm) ?? [];
  assert.equal(definitions.length, 1, "prod must define one shared TTL local");
  for (const moduleName of ["shorts_api", "house_price_collector"]) {
    assert.match(
      block(prodMain, `module "${moduleName}"`),
      /crawl_delta_ttl_hours\s*=\s*local\.crawl_delta_ttl_hours\b/,
      `${moduleName} must receive the shared local`,
    );
  }
});

test("the shorts API service and collector job both receive CRAWL_DELTA_TTL_HOURS", () => {
  const service = block(main, 'resource "google_cloud_run_v2_service" "shorts_api"');
  const job = block(collectorMain, 'resource "google_cloud_run_v2_job" "collector"');
  const expected = /env\s*\{\s*name\s*=\s*"CRAWL_DELTA_TTL_HOURS"\s*value\s*=\s*tostring\(var\.crawl_delta_ttl_hours\)\s*\}/;
  assert.match(service, expected, "the API service must receive the module TTL, not only a scheduler override");
  assert.match(job, expected, "every collector invocation must inherit the module TTL");
});
