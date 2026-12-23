import { test } from "node:test";
import assert from "node:assert/strict";
import worker, {
  evaluateFlaggrBooleanLocally,
  extractWebEvalContext,
  resetWebOriginRouterState,
  WEB_DEEPHOST_BREAKER_THRESHOLD,
} from "./web-origin-router.js";

const DEEPHOST = "https://shorted-web.apps.deephost.benebsworth.com";
const FLAGGR_URL = "https://flaggr.dev";

function baseEnv(overrides = {}) {
  return {
    DEEPHOST_WEB_ORIGIN: DEEPHOST,
    FLAGGR_API_KEY: "fgr_test_key",
    FLAGGR_SERVICE_ID: "service-1792895635757",
    FLAGGR_ENVIRONMENT: "production",
    FLAGGR_API_URL: FLAGGR_URL,
    WEB_DEEPHOST_FLAGGR_KEY: "shorted-web-deephost-primary",
    ...overrides,
  };
}

function makeCtx() {
  const pending = [];
  return {
    waitUntil(p) {
      pending.push(p);
    },
    async flush() {
      await Promise.allSettled(pending);
    },
  };
}

test("flag OFF routes straight to Vercel with zero DeepHost calls", async (t) => {
  resetWebOriginRouterState();
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = typeof input === "string" ? input : input.url;
    calls.push(url);
    if (url.startsWith(FLAGGR_URL)) {
      return new Response(
        JSON.stringify({
          flags: [{ key: "shorted-web-deephost-primary", enabled: false, defaultValue: false }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("<html>vercel</html>", { status: 200, headers: { "x-vercel-cache": "HIT" } });
  });

  const ctx = makeCtx();
  const res = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), baseEnv(), ctx);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "<html>vercel</html>");
  assert.equal(res.headers.get("x-shorted-web-origin"), "vercel");
  assert.equal(res.headers.get("x-flaggr-flags"), "shorted-web-deephost-primary=false");
  assert.ok(!calls.some((u) => u.startsWith(DEEPHOST)));
});

test("flag ON with owner override routes matched canary user to DeepHost, rewrites Location, and bridges x-nextjs-cache", async (t) => {
  resetWebOriginRouterState();
  const seenHeaders = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith(FLAGGR_URL)) {
      return new Response(
        JSON.stringify({
          flags: [
            {
              key: "shorted-web-deephost-primary",
              enabled: true,
              defaultValue: false,
              overrides: [{ priority: 10, value: true, identifiers: ["ben@shorted.com.au"] }],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.startsWith(DEEPHOST)) {
      seenHeaders.push(Object.fromEntries(new Headers(init?.headers).entries()));
      return new Response("<html>deephost</html>", {
        status: 307,
        headers: {
          location: `${DEEPHOST}/shorts/BHP`,
          "x-nextjs-cache": "HIT",
        },
      });
    }
    return new Response("<html>vercel</html>", { status: 200 });
  });

  const ctx = makeCtx();
  // 1. Targeted owner canary hits DeepHost
  const canaryReq = new Request("https://shorted.com.au/shorts/bhp", {
    headers: { "x-shorted-canary-target": "ben@shorted.com.au" },
  });
  const dhRes = await worker.fetch(canaryReq, baseEnv(), ctx);
  assert.equal(dhRes.status, 307);
  assert.equal(dhRes.headers.get("x-shorted-web-origin"), "deephost");
  assert.equal(dhRes.headers.get("x-flaggr-flags"), "shorted-web-deephost-primary=true");
  assert.equal(dhRes.headers.get("location"), "https://shorted.com.au/shorts/BHP");
  assert.equal(dhRes.headers.get("x-vercel-cache"), "HIT");
  assert.equal(seenHeaders[0]["x-forwarded-host"], "shorted.com.au");
  assert.equal(seenHeaders[0]["x-forwarded-proto"], "https");

  // 2. Non-targeted anonymous user stays on Vercel (served from cached Flaggr snapshot!)
  const anonRes = await worker.fetch(new Request("https://shorted.com.au/shorts/bhp"), baseEnv(), ctx);
  assert.equal(anonRes.headers.get("x-shorted-web-origin"), "vercel");
});

test("automatic GET failover to Vercel on DeepHost 502 reports to Flaggr and opens circuit breaker after threshold", async (t) => {
  resetWebOriginRouterState();
  const flaggrErrors = [];
  let dhCalls = 0;

  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("/api/sdk/v1/flags")) {
      return new Response(
        JSON.stringify({
          flags: [{ key: "shorted-web-deephost-primary", enabled: true, defaultValue: true }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/sdk/v1/errors")) {
      flaggrErrors.push(JSON.parse(init.body));
      return new Response("{}", { status: 200 });
    }
    if (url.startsWith(DEEPHOST)) {
      dhCalls += 1;
      return new Response("Bad Gateway", { status: 502 });
    }
    return new Response("<html>vercel-fallback</html>", { status: 200 });
  });

  const ctx = makeCtx();
  for (let i = 0; i < WEB_DEEPHOST_BREAKER_THRESHOLD; i++) {
    const res = await worker.fetch(new Request("https://shorted.com.au/top"), baseEnv(), ctx);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "<html>vercel-fallback</html>");
    assert.equal(res.headers.get("x-shorted-web-origin"), "vercel-fallback");
  }
  await ctx.flush();
  assert.equal(dhCalls, WEB_DEEPHOST_BREAKER_THRESHOLD);
  assert.equal(flaggrErrors.length, WEB_DEEPHOST_BREAKER_THRESHOLD);
  assert.equal(flaggrErrors[0].route, "/top");

  // Next request sees open circuit breaker and skips DeepHost entirely
  const cbRes = await worker.fetch(new Request("https://shorted.com.au/top"), baseEnv(), ctx);
  assert.equal(cbRes.headers.get("x-shorted-web-origin"), "vercel-circuit-open");
  assert.equal(dhCalls, WEB_DEEPHOST_BREAKER_THRESHOLD);
});

test("POST mutations do NOT replay against Vercel after DeepHost 502 (prevents double-submit)", async (t) => {
  resetWebOriginRouterState();
  let vercelCalls = 0;

  t.mock.method(globalThis, "fetch", async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("/api/sdk/v1/flags")) {
      return new Response(
        JSON.stringify({
          flags: [{ key: "shorted-web-deephost-primary", enabled: true, defaultValue: true }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/sdk/v1/errors")) return new Response("{}", { status: 200 });
    if (url.startsWith(DEEPHOST)) return new Response("upstream 502", { status: 502 });
    vercelCalls += 1;
    return new Response("vercel", { status: 200 });
  });

  const ctx = makeCtx();
  const res = await worker.fetch(
    new Request("https://shorted.com.au/api/stripe/checkout", { method: "POST", body: "{}" }),
    baseEnv(),
    ctx,
  );
  assert.equal(res.status, 502);
  assert.equal(res.headers.get("x-shorted-web-origin"), "deephost-5xx");
  assert.equal(vercelCalls, 0);
});

test("extractWebEvalContext & evaluateFlaggrBooleanLocally support cookie canary and percentage rollouts", () => {
  const req = new Request("https://shorted.com.au/ownership", {
    headers: { cookie: "__cf_bm=abc; shorted_web_canary=owner-1" },
  });
  const evalCtx = extractWebEvalContext(req);
  assert.equal(evalCtx.canaryTarget, "owner-1");
  assert.equal(evalCtx.path, "/ownership");

  const pctFlag = {
    key: "shorted-web-deephost-primary",
    enabled: true,
    defaultValue: false,
    targeting: [{ conditions: [], rolloutPercentage: 100, value: true }],
  };
  assert.equal(evaluateFlaggrBooleanLocally(pctFlag, evalCtx, false), true);
});
