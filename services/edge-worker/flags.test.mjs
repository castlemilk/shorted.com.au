// The flag code every Worker carries (scripts/flags.mjs writes it in): it answers as the site
// does, and the Workers in front of shorted.com.au agree on who serves a request.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { WORKERS, withSharedCode } from "../../scripts/flags.mjs";
import { signFlaggrTargetCookie } from "./auth-session.js";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const { cases, visitors } = JSON.parse(read("web/src/@/lib/flags/__tests__/cases.json"));

const KEY = "shorted-web-deephost-primary";
const DEEPHOST = "https://deephost.test";
const ENV = { DEEPHOST_WEB_ORIGIN: DEEPHOST, FLAGGR_API_KEY: "k", FLAGGR_SERVICE_ID: "s" };

/** The marked block of a Worker, as a module of its own. */
async function carried(worker, ...names) {
  const block = /\/\/ >>> shared flag code[\s\S]*\/\/ <<< shared flag code/.exec(read(worker))[0];
  return import(`data:text/javascript,${encodeURIComponent(`${block}\nexport { ${names.join(", ")} };`)}`);
}

for (const worker of Object.keys(WORKERS)) {
  test(`${worker} carries the current shared code`, () => {
    assert.equal(read(worker), withSharedCode(worker, read(worker)), "Run: node scripts/flags.mjs sync");
  });

  test(`${worker} answers a flag as the site does`, async () => {
    const { evaluateFlag } = await carried(worker, "evaluateFlag");
    for (const { name, flag, on, reason } of cases) {
      const whole = flag && { key: "a-flag", enabled: true, defaultValue: false, ...flag };
      const answers = Object.entries(visitors).map(([who, visitor]) => [who, evaluateFlag(whole, visitor)]);
      assert.deepEqual(answers.filter(([, answer]) => answer.value).map(([who]) => who), on, name);
      if (reason) assert.ok(answers.every(([, answer]) => answer.reason === reason), name);
    }
  });
}

const flagsUnderTest = {
  "off for everyone": { defaultValue: false },
  "on by default": { defaultValue: true },
  "switched off": { enabled: false, targeting: [{ conditions: [], value: true }] },
  "an email rule": { targeting: [{ conditions: [{ property: "email", operator: "equals", value: "ben@example.com" }], value: true }] },
  "an email override": { overrides: [{ identifiers: ["ben@example.com"], value: true }] },
  "everyone by a rule": { targeting: [{ conditions: [], value: true }] },
  ...Object.fromEntries([10, 50, 90].map((share) => [
    `${share}% of visitors`, { targeting: [{ conditions: [], value: true, rolloutPercentage: share }] },
  ])),
};

test("a page and its style files go to the same place, whatever the flag says", async (t) => {
  const { default: router } = await import("./web-origin-router.js");
  const { default: documents } = await import("./public-documents.js");
  const ben = `__Secure-next-auth.session-token=x; shorted_flaggr_target=${await signFlaggrTargetCookie({ email: "ben@example.com", userId: "u-ben" }, "k")}`;
  const visits = [
    ["Ben", { cookie: ben, "cf-connecting-ip": "203.0.113.1" }],
    ...Array.from({ length: 40 }, (_, i) => [`visitor ${i}`, { cookie: "theme=dark", "cf-connecting-ip": `198.51.100.${i}` }]),
  ];
  let service = 0;
  for (const [name, parts] of Object.entries(flagsUnderTest)) {
    const env = { ...ENV, FLAGGR_SERVICE_ID: `s${service++}` }; // a snapshot of its own
    let served;
    t.mock.method(globalThis, "fetch", async (input) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("/api/sdk/v1/flags")) {
        return Response.json({ flags: [{ key: KEY, enabled: true, defaultValue: false, ...parts }] });
      }
      if (url.startsWith("https://flaggr.dev")) return new Response(null, { status: 204 });
      served = url.startsWith(DEEPHOST) ? "deephost" : "vercel";
      return new Response("body");
    });
    const places = new Set();
    for (const [who, headers] of visits) {
      const go = async (worker, path) => {
        await worker.fetch(new Request(`https://shorted.com.au${path}`, { headers }), env, { waitUntil() {} });
        return served;
      };
      const page = await go(documents, "/top");
      assert.equal(await go(router, "/_next/static/css/a.css"), page, `${name}: ${who}`);
      assert.equal(await go(router, "/shorts/BHP"), page, `${name}: ${who}, another page`);
      places.add(page);
      if (who === "Ben" && name.startsWith("an email")) assert.equal(page, "deephost", name);
      if (who !== "Ben" && name.startsWith("an email")) assert.equal(page, "vercel", name);
    }
    if (name.includes("%")) assert.equal(places.size, 2, `${name} reaches some and not others`);
  }
});

test("a copy every visitor shares does not depend on who asked first", async (t) => {
  const { deepHostChoice, resetDeepHostChoice } = await carried("services/edge-worker/image-cache.js", "deepHostChoice", "resetDeepHostChoice");
  const expected = { "on by default": true, "everyone by a rule": true };
  for (const [name, parts] of Object.entries(flagsUnderTest)) {
    resetDeepHostChoice();
    t.mock.method(globalThis, "fetch", async () =>
      Response.json({ flags: [{ key: KEY, enabled: true, defaultValue: false, ...parts }] }));
    // Nobody in particular, or the bare request public-documents.js fills its shared copy with.
    for (const request of [null, new Request("https://shorted.com.au/top", { headers: { accept: "text/html" } })]) {
      assert.equal((await deepHostChoice(ENV, request, null)).enabled, expected[name] ?? false, name);
    }
  }
});

test("the choice is Vercel when Flaggr has been away for more than 30 seconds", async (t) => {
  const { deepHostChoice } = await carried("services/edge-worker/public-documents.js", "deepHostChoice");
  const start = Date.now();
  let away = false;
  t.mock.method(globalThis, "fetch", async () => {
    if (away) throw new Error("offline");
    return Response.json({ flags: [{ key: KEY, enabled: true, defaultValue: true }] });
  });
  const at = async (ms) => (await deepHostChoice(ENV, null, null, start + ms)).enabled;
  assert.equal(await at(0), true);
  away = true;
  assert.equal(await at(20_000), true);
  assert.equal(await at(40_000), false);
});

test("a canary cookie that cannot be decoded is ignored", async () => {
  const { extractWebEvalContext } = await import("./web-origin-router.js");
  const request = new Request("https://shorted.com.au/", { headers: { cookie: "shorted_web_canary=%E0%A4%A" } });
  assert.equal(extractWebEvalContext(request).canaryTarget, "");
});
