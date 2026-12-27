import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { textOf } from "./check.mjs";
import { conditions } from "./conditions.mjs";
import { pages, routes } from "./pages.mjs";
import { chance, isoDay, tradingDays } from "./seed/random.mjs";
import { PORTS, SHIFT } from "./ports.mjs";

test("every page with a part to fill in has an address to open it at", async () => {
  // Links that are read from a page are looked for when it runs.
  const { problems } = await pages(async () => "");
  assert.deepEqual(problems.filter((problem) => problem.includes("EXAMPLES")), []);
  assert.ok(routes().length > 100);
  assert.ok(!routes().some((route) => /admin|uplift/.test(route)));
});

test("the browser tests ask the same addresses", () => {
  const kit = readFileSync(new URL("../../e2e-local/kit.ts", import.meta.url), "utf8");
  const [site, gateway] = [...kit.matchAll(/(?:SITE|GATEWAY) = `http:\/\/localhost:\$\{(\d+) \+ shift\}`/g)].map((found) => Number(found[1]) + SHIFT);
  assert.deepEqual([site, gateway], [PORTS.site, PORTS.gateway]);
});

test("figures are the same on every machine", () => {
  assert.equal(chance("BHP", "level"), chance("BHP", "level"));
  assert.notEqual(chance("BHP", 1), chance("BHP", 2));
  const days = tradingDays(new Date("2026-12-21T00:00:00Z"), new Date("2027-01-04T00:00:00Z")).map(isoDay);
  assert.ok(!days.includes("2026-12-25") && !days.includes("2026-12-27") && days.includes("2026-12-24"));
});

test("a condition answers for the API as often as it was asked to", async () => {
  const ask = async (where, url) => {
    let status = null;
    const answered = await conditions.apply(where, { method: "GET", url }, { writeHead: (code) => { status = code; }, end() {}, destroyed: false });
    return answered ? status : null;
  };
  conditions.set([{ match: "GetStock", status: 503, times: 1 }]);
  assert.equal(await ask("page", "/shorts/BHP?GetStock"), null);
  assert.equal(await ask("api", "/x/GetTopShorts"), null);
  assert.equal(await ask("api", "/x/GetStock"), 503);
  assert.equal(await ask("api", "/x/GetStock"), null);
  assert.throws(() => conditions.set([{ status: 200 }]));
  conditions.set([]);
});

test("the text of a page leaves its scripts out", () => {
  assert.equal(textOf("<p>One</p><script>undefined</script><b>two</b>"), "One two");
});
