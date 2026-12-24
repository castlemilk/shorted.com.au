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

test("caches published anonymous DeepHost HTML and static assets in PoP cache while bypassing authenticated sessions", async (t) => {
  resetWebOriginRouterState();
  const store = new Map();
  const prevCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: {
      default: {
        match: async (key) => store.get(String(key))?.clone(),
        put: async (key, resp) => store.set(String(key), resp.clone()),
      },
    },
  });
  t.after(() => (prevCaches ? Object.defineProperty(globalThis, "caches", prevCaches) : delete globalThis.caches));

  let dhHtmlCalls = 0;
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("/api/sdk/v1/flags")) {
      return new Response(
        JSON.stringify({ flags: [{ key: "shorted-web-deephost-primary", enabled: true, defaultValue: true }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.startsWith(DEEPHOST)) {
      dhHtmlCalls += 1;
      return new Response("<html>BHP</html>", {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=0, must-revalidate",
          "x-shorted-document": "public-stock-isr-v1",
          "x-nextjs-cache": "HIT",
        },
      });
    }
    return new Response("vercel", { status: 200 });
  });

  const ctx = makeCtx();
  // First anonymous request fills PoP cache from DeepHost
  const r1 = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), baseEnv(), ctx);
  await ctx.flush();
  assert.equal(r1.headers.get("x-shorted-web-origin"), "deephost");
  assert.equal(dhHtmlCalls, 1);

  // Second anonymous request serves directly from PoP cache (0 DeepHost origin hits!)
  const r2 = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), baseEnv(), ctx);
  assert.equal(r2.headers.get("x-shorted-web-origin"), "deephost-edge-hit");
  assert.equal(dhHtmlCalls, 1);

  // Signed-in request bypasses shared PoP HTML cache
  const rAuth = await worker.fetch(
    new Request("https://shorted.com.au/shorts/BHP", {
      headers: { cookie: "__Secure-next-auth.session-token=user-jwt" },
    }),
    baseEnv(),
    ctx,
  );
  assert.equal(rAuth.headers.get("x-shorted-web-origin"), "deephost");
  assert.equal(dhHtmlCalls, 2);
});

test("public GET HTTP 500 on DeepHost seamlessly fails over to Vercel", async (t) => {
  resetWebOriginRouterState();
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("/api/sdk/v1/flags")) {
      return new Response(
        JSON.stringify({ flags: [{ key: "shorted-web-deephost-primary", enabled: true, defaultValue: true }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/sdk/v1/errors")) return new Response("{}", { status: 200 });
    if (url.startsWith(DEEPHOST)) return new Response("Internal Server Error", { status: 500 });
    return new Response("<html>vercel-ok</html>", { status: 200 });
  });

  const ctx = makeCtx();
  const res = await worker.fetch(new Request("https://shorted.com.au/shorts/CBA"), baseEnv(), ctx);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "<html>vercel-ok</html>");
  assert.equal(res.headers.get("x-shorted-web-origin"), "vercel-fallback");
});

// A page that only flagged visitors get shares its URL with the page everybody else gets, so
// it says no-store to the CDN alone (web/src/@/lib/uplift/middleware.ts).
for (const [name, value] of [
  ["cloudflare-cdn-cache-control", "no-store"],
  ["cdn-cache-control", "private, max-age=60"],
]) {
  test(`never stores a DeepHost page whose ${name} says ${value}`, async (t) => {
    resetWebOriginRouterState();
    const store = new Map();
    const prevCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
    Object.defineProperty(globalThis, "caches", {
      configurable: true,
      value: {
        default: {
          match: async (key) => store.get(String(key))?.clone(),
          put: async (key, resp) => store.set(String(key), resp.clone()),
        },
      },
    });
    t.after(() => (prevCaches ? Object.defineProperty(globalThis, "caches", prevCaches) : delete globalThis.caches));

    let flagged = true;
    t.mock.method(globalThis, "fetch", async (input) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("/api/sdk/v1/flags")) {
        return new Response(
          JSON.stringify({ flags: [{ key: "shorted-web-deephost-primary", enabled: true, defaultValue: true }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(flagged ? "<html>new look</html>" : "<html>today's look</html>", {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=0, must-revalidate",
          "x-shorted-document": "public-stock-isr-v1",
          "x-nextjs-cache": "HIT",
          ...(flagged ? { [name]: value } : {}),
        },
      });
    });

    const ctx = makeCtx();
    const visit = async () => {
      const res = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), baseEnv(), ctx);
      await ctx.flush();
      return [await res.text(), res.headers.get("x-shorted-web-origin")];
    };
    assert.deepEqual(await visit(), ["<html>new look</html>", "deephost"]);
    assert.ok(![...store.keys()].some((key) => key.includes("/shorts/BHP")));

    // The flag goes off: the next visitor gets today's page at once, and that one is shared.
    flagged = false;
    assert.deepEqual(await visit(), ["<html>today's look</html>", "deephost"]);
    assert.deepEqual(await visit(), ["<html>today's look</html>", "deephost-edge-hit"]);
  });
}

test("caches Next.js standalone HTML with s-maxage Cache-Control (without literal public) and respects s-maxage TTL", async (t) => {
  resetWebOriginRouterState();
  const store = new Map();
  globalThis.caches = {
    default: {
      match: async (key) => {
        const k = typeof key === "string" ? key : key.url;
        const found = store.get(k);
        return found ? found.clone() : undefined;
      },
      put: async (key, resp) => {
        const k = typeof key === "string" ? key : key.url;
        store.set(k, resp.clone());
      },
    },
  };
  t.after(() => {
    delete globalThis.caches;
  });

  let dhCalls = 0;
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith(FLAGGR_URL)) {
      return new Response(
        JSON.stringify({
          flags: [{ key: "shorted-web-deephost-primary", enabled: true, defaultValue: true, overrides: [], targeting: [] }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.startsWith(DEEPHOST)) {
      dhCalls++;
      return new Response("<html>BHP standalone ISR</html>", {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "s-maxage=3600, stale-while-revalidate=31532400",
          "x-shorted-document": "public-stock-isr-v1",
          "x-nextjs-cache": "HIT",
        },
      });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const ctx = makeCtx();
  const r1 = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), baseEnv(), ctx);
  await ctx.flush();
  assert.equal(r1.headers.get("x-shorted-web-origin"), "deephost");
  const r2 = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), baseEnv(), ctx);
  await ctx.flush();
  assert.equal(r2.headers.get("x-shorted-web-origin"), "deephost-edge-hit");
  assert.equal(dhCalls, 1);
  const storedEntry = [...store.entries()].find(([k]) => k.includes("/shorts/BHP"))?.[1];
  assert.equal(storedEntry?.headers.get("cache-control"), "public, max-age=3600");
});
