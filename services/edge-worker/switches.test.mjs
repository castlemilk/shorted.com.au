// The features a Flaggr flag takes down without a release. On, nothing changes. Off, missing, or
// with Flaggr out of reach, the API is told and no stored copy is used or made.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { FLAGS } from "../../web/src/@/lib/flags/registry.ts";
import worker, { SWITCHED_OFF_HEADER, resetHotCacheForTests, resetShortsVkeFlagCache } from "./worker.js";

const API = "https://api.shorted.com.au";
const ORIGIN = "https://shorts.test";
const ENV = { SHORTS_API_ORIGIN: ORIGIN, FLAGGR_API_KEY: "k", FLAGGR_SERVICE_ID: "s", EDGE_ANALYTICS_SAMPLE_RATE: "0" };
const REGISTER = "/shorts.v1alpha1.PoliticiansService/ListStockPoliticians";
const VERDICT = "/shorts.v1alpha1.StockService/GetStockVerdict";
const SWITCHES = ["politician-interests", "stock-verdict", "mcp-cards"];

// As docs/feature-flags.md says to make one: on through a rule for everyone, off by its toggle.
const flag = (key, enabled) => ({ key, enabled, defaultValue: false, targeting: [{ conditions: [], value: true }] });

/** The API and Flaggr, as the Worker sees them. `flaggr.answer` returns the flags, or throws. */
async function withWorld(run) {
  const real = { fetch: globalThis.fetch, now: Date.now, caches: globalThis.caches };
  const flaggr = { asked: 0, answer: () => [] };
  const origin = [];
  let clock = real.now();
  Date.now = () => clock;
  const stored = new Map();
  const at = (key) => key.url ?? String(key);
  globalThis.caches = {
    default: {
      match: async (key) => stored.get(at(key))?.clone(),
      put: async (key, response) => void stored.set(at(key), response),
    },
  };
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (request.url.startsWith("https://flaggr.dev/")) {
      flaggr.asked += 1;
      return Response.json({ flags: flaggr.answer() });
    }
    origin.push({ path: new URL(request.url).pathname, off: request.headers.get(SWITCHED_OFF_HEADER) });
    return Response.json({ answer: origin.length }, { headers: { "X-Shorted-Build": "test" } });
  };
  resetHotCacheForTests();
  resetShortsVkeFlagCache();
  try {
    await run({
      flaggr,
      origin,
      later: (ms) => (clock += ms),
      ask: async (path, headers = {}, env = ENV) => {
        const get = path.startsWith("/api/");
        const response = await worker.fetch(
          new Request(API + path, {
            method: get ? "GET" : "POST",
            headers: { "content-type": "application/json", "connect-protocol-version": "1", ...headers },
            body: get ? undefined : "{}",
          }),
          env,
          { waitUntil() {} },
        );
        return { cache: response.headers.get("X-Shorted-Cache"), ...(await response.json()) };
      },
    });
  } finally {
    globalThis.fetch = real.fetch;
    globalThis.caches = real.caches;
    Date.now = real.now;
    resetHotCacheForTests();
    resetShortsVkeFlagCache();
  }
}

const on = () => SWITCHES.map((key) => flag(key, true));
const down = () => { throw new Error("Flaggr is out of reach"); };

test("a feature whose flag is on is served as before, from the copy the edge holds", () =>
  withWorld(async ({ flaggr, origin, ask }) => {
    flaggr.answer = on;
    for (const path of [REGISTER, VERDICT]) {
      const first = await ask(path);
      assert.deepEqual([first.cache, (await ask(path)).cache, (await ask(path)).answer], ["MISS", "HOT", first.answer]);
    }
    await ask("/mcp");
    assert.deepEqual(origin.map(({ off }) => off), [null, null, null]);
    assert.equal(flaggr.asked, 1, "one read of Flaggr does for them all");
  }));

for (const [name, answer, env] of [
  ["is not in Flaggr", () => [], ENV],
  ["cannot be asked about", down, ENV],
  ["cannot be asked about, for want of settings", on, { ...ENV, FLAGGR_API_KEY: "" }],
]) {
  test(`a feature whose flag ${name} is off`, () =>
    withWorld(async ({ flaggr, origin, ask }) => {
      flaggr.answer = answer;
      for (const path of [REGISTER, VERDICT, "/mcp"]) await ask(path, {}, env);
      assert.deepEqual(origin.map(({ off }) => off), ["politician-interests", "stock-verdict", "politician-interests,stock-verdict,mcp-cards"]);
    }));
}

test("when Flaggr goes down the last answer stands for 30 seconds, then both are off, and they come back with it", () =>
  withWorld(async ({ flaggr, origin, ask, later }) => {
    flaggr.answer = on;
    const stored = await ask(REGISTER);
    flaggr.answer = down;
    later(29_000);
    assert.equal((await ask(REGISTER)).cache, "HOT");
    later(1_000);
    assert.equal((await ask(REGISTER)).cache, "BYPASS");
    assert.equal(origin.at(-1).off, "politician-interests");
    flaggr.answer = on;
    later(15_000);
    assert.equal((await ask(REGISTER)).answer, stored.answer, "nothing empty was stored meanwhile");
  }));

test("one failed read does not take a feature away", () =>
  withWorld(async ({ flaggr, origin, ask }) => {
    flaggr.answer = () => (flaggr.asked === 1 ? down() : on());
    await ask(REGISTER);
    assert.equal(origin.at(-1).off, null);
  }));

test("a flag that is switched off reaches the API past every stored copy, and on again uses them", () =>
  withWorld(async ({ flaggr, origin, ask, later }) => {
    flaggr.answer = on;
    const stored = await ask(REGISTER);
    await ask(VERDICT);

    flaggr.answer = () => [flag("politician-interests", false), flag("stock-verdict", true)];
    later(30_000); // the longest an old answer is trusted
    for (let i = 0; i < 2; i += 1) assert.equal((await ask(REGISTER)).cache, "BYPASS");
    assert.deepEqual(origin.slice(-2).map(({ off }) => off), ["politician-interests", "politician-interests"]);
    assert.equal((await ask(VERDICT)).cache, "HOT", "the other feature is left alone");

    flaggr.answer = on;
    later(30_000);
    assert.equal((await ask(REGISTER)).answer, stored.answer);
  }));

test("MCP is told of every switch, and other reads of none", () =>
  withWorld(async ({ flaggr, origin, ask }) => {
    flaggr.answer = () => SWITCHES.map((key) => flag(key, false));
    await ask("/mcp");
    await ask("/api/v1/politician-gifts");
    await ask("/api/v1/politician-appointments");
    await ask("/shorts.v1alpha1.StockService/GetStock");
    await ask("/shorts.v1alpha1.PoliticiansService/GetDonationsOverview");
    assert.deepEqual(origin.map(({ off }) => off), ["politician-interests,stock-verdict,mcp-cards", "politician-interests", null, null, null]);
  }));

test("a caller cannot switch anything off", () =>
  withWorld(async ({ flaggr, origin, ask }) => {
    flaggr.answer = on;
    await ask(REGISTER, { [SWITCHED_OFF_HEADER]: "politician-interests" });
    await ask("/mcp", { [SWITCHED_OFF_HEADER]: "politician-interests" });
    assert.deepEqual(origin.map(({ off }) => off), [null, null]);
  }));

test("while Flaggr is out of reach nobody waits on it twice, and it is asked again later", () =>
  withWorld(async ({ flaggr, origin, ask, later }) => {
    flaggr.answer = down;
    await ask("/mcp");
    await ask("/mcp");
    assert.equal(flaggr.asked, 2, "asked twice for the first request, and not for the second");
    flaggr.answer = on;
    later(15_000);
    await ask("/mcp");
    assert.equal(origin.at(-1).off, null);
  }));

test("the switches are the registry's, and the paths are the handlers in Go that obey them", () => {
  const source = readFileSync(new URL("worker.js", import.meta.url), "utf8");
  for (const key of SWITCHES) assert.equal(FLAGS[key].fallback, false, key);

  const listed = /politician-gifts\$\|[^(]*\(\?:([\w|]+)\)/.exec(source)[1].split("|");
  const service = new URL("../shorts/internal/services/shorts/", import.meta.url);
  const obeying = readdirSync(service)
    .filter((file) => file.endsWith(".go") && !file.endsWith("_test.go"))
    .flatMap((file) => readFileSync(new URL(file, service), "utf8").split(/^(?=func )/m))
    .filter((body) => body.includes("!registerEnabled(ctx)"))
    .map((body) => /^func \(s \*ShortsServer\) (\w+)/.exec(body)[1]);
  assert.deepEqual(listed, obeying.sort());

  const names = readFileSync(new URL("../shorts/internal/switches/switches.go", import.meta.url), "utf8");
  assert.equal(/Header = "([^"]+)"/.exec(names)[1].toLowerCase(), SWITCHED_OFF_HEADER);
  for (const key of SWITCHES) assert.ok(names.includes(`"${key}"`), key);
});
