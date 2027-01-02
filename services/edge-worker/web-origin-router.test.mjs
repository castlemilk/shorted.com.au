import { test } from "node:test";
import assert from "node:assert/strict";
import worker, {
  buildRevalidateMirrorUrl,
  extractWebEvalContext,
  resetWebOriginRouterState,
  verifyFlaggrTargetCookie,
  WEB_DEEPHOST_BREAKER_THRESHOLD,
} from "./web-origin-router.js";
import { signFlaggrTargetCookie } from "./auth-session.js";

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

test("extractWebEvalContext reads the canary cookie", () => {
  const req = new Request("https://shorted.com.au/ownership", {
    headers: { cookie: "__cf_bm=abc; shorted_web_canary=owner-1" },
  });
  const evalCtx = extractWebEvalContext(req);
  assert.equal(evalCtx.canaryTarget, "owner-1");
  assert.equal(evalCtx.targetingKey, "owner-1");
  assert.equal(evalCtx.path, "/ownership");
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

test("targets ONLY verified ben.ebsworth@gmail.com via HMAC cookie while rejecting spoofed cookies and keeping others on Vercel", async (t) => {
  resetWebOriginRouterState();
  const env = baseEnv();
  const benCookie = await signFlaggrTargetCookie(
    { email: "ben.ebsworth@gmail.com", userId: "JhKP8T9HoITH07eNBs4BOidsszP2" },
    env.FLAGGR_API_KEY,
  );
  assert.ok(benCookie);
  const verified = await verifyFlaggrTargetCookie(`shorted_flaggr_target=${benCookie}`, env.FLAGGR_API_KEY);
  assert.deepEqual(verified, { email: "ben.ebsworth@gmail.com", userId: "JhKP8T9HoITH07eNBs4BOidsszP2" });
  const tampered = await verifyFlaggrTargetCookie(`shorted_flaggr_target=${benCookie}tampered`, env.FLAGGR_API_KEY);
  assert.equal(tampered, null);

  t.mock.method(globalThis, "fetch", async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith(FLAGGR_URL)) {
      return new Response(
        JSON.stringify({
          flags: [
            {
              key: "shorted-web-deephost-primary",
              enabled: true,
              defaultValue: false,
              overrides: [],
              targeting: [
                {
                  id: "ben-only",
                  conditions: [{ property: "email", operator: "equals", value: "ben.ebsworth@gmail.com" }],
                  conditionOperator: "and",
                  value: true,
                  rolloutPercentage: 100,
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.startsWith(DEEPHOST)) {
      return new Response("deephost-page", { status: 200 });
    }
    return new Response("vercel-page", { status: 200 });
  });

  const ctx = makeCtx();
  // 1. Signed-in Ben -> DeepHost
  const benRes = await worker.fetch(
    new Request("https://shorted.com.au/shorts/BHP", {
      headers: { cookie: `__Secure-next-auth.session-token=enc; shorted_flaggr_target=${benCookie}` },
    }),
    env,
    ctx,
  );
  assert.equal(benRes.headers.get("x-shorted-web-origin"), "deephost");
  assert.equal(benRes.headers.get("x-flaggr-flags"), "shorted-web-deephost-primary=true");

  // 2. Spoofed cookie -> rejected, stays on Vercel
  const spoofRes = await worker.fetch(
    new Request("https://shorted.com.au/shorts/BHP", {
      headers: { cookie: `shorted_flaggr_target=${benCookie.slice(0, -4)}AAAA` },
    }),
    env,
    ctx,
  );
  assert.equal(spoofRes.headers.get("x-shorted-web-origin"), "vercel");

  // 3. Normal anonymous user -> stays on Vercel
  const anonRes = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), env, ctx);
  assert.equal(anonRes.headers.get("x-shorted-web-origin"), "vercel");
  await ctx.flush();
});

test("symmetric /_next/static/* 404 asset fallback prevents broken CSS/JS chunks across DeepHost and Vercel without tripping breaker", async (t) => {
  resetWebOriginRouterState();
  let flagEnabled = true;
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith(FLAGGR_URL)) {
      return new Response(
        JSON.stringify({
          flags: [{ key: "shorted-web-deephost-primary", enabled: flagEnabled, defaultValue: flagEnabled, overrides: [], targeting: [] }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url === `${DEEPHOST}/_next/static/css/vercel-hash.css`) {
      return new Response("not found", { status: 404 });
    }
    if (url === "https://shorted.com.au/_next/static/css/vercel-hash.css") {
      return new Response("body{color:green}", {
        status: 200,
        headers: { "content-type": "text/css", "cache-control": "public, max-age=31536000, immutable" },
      });
    }
    if (url === "https://shorted.com.au/_next/static/chunks/deephost-hash.js") {
      return new Response("not found", { status: 404 });
    }
    if (url === `${DEEPHOST}/_next/static/chunks/deephost-hash.js`) {
      return new Response("console.log('dh')", {
        status: 200,
        headers: { "content-type": "application/javascript", "cache-control": "public, max-age=31536000, immutable" },
      });
    }
    if (url === `${DEEPHOST}/shorts/BHP`) {
      return new Response("<html>ok</html>", { status: 200 });
    }
    return new Response("unexpected", { status: 500 });
  });

  const ctx = makeCtx();
  // Repeated DeepHost 404s on Vercel-hashed CSS fall back cleanly to Vercel and never open circuit breaker.
  for (let i = 0; i < WEB_DEEPHOST_BREAKER_THRESHOLD + 2; i++) {
    const res = await worker.fetch(new Request("https://shorted.com.au/_next/static/css/vercel-hash.css"), baseEnv(), ctx);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-shorted-web-origin"), "vercel-asset-fallback");
    assert.equal(await res.text(), "body{color:green}");
  }
  const stillOpen = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), baseEnv(), ctx);
  assert.equal(stillOpen.headers.get("x-shorted-web-origin"), "deephost");

  // Flag OFF: browser holding cached DeepHost HTML requests DeepHost-hashed JS -> Vercel 404 falls back to DeepHost.
  resetWebOriginRouterState();
  flagEnabled = false;
  const reverseRes = await worker.fetch(new Request("https://shorted.com.au/_next/static/chunks/deephost-hash.js"), baseEnv(), ctx);
  assert.equal(reverseRes.status, 200);
  assert.equal(reverseRes.headers.get("x-shorted-web-origin"), "deephost-asset-fallback");
  assert.equal(await reverseRes.text(), "console.log('dh')");
  await ctx.flush();
});

test("never stores a DeepHost HTML page containing data-isr-shell=\"empty\" in PoP cache", async (t) => {
  resetWebOriginRouterState();
  const popStore = new Map();
  const prevCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async (key) => {
        const hit = popStore.get(typeof key === "string" ? key : key.url);
        return hit ? hit.clone() : undefined;
      },
      put: async (key, resp) => {
        popStore.set(typeof key === "string" ? key : key.url, resp.clone());
      },
    },
  };
  t.after(() => {
    globalThis.caches = prevCaches;
  });

  t.mock.method(globalThis, "fetch", async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith("https://flaggr.dev/api/sdk/v1/flags")) {
      return new Response(
        JSON.stringify({
          flags: [{ key: "shorted-web-deephost-primary", enabled: true, defaultValue: true, rules: [], overrides: {} }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url === `${DEEPHOST}/ownership`) {
      return new Response('<html><body><span hidden data-isr-shell="empty"></span>Ownership data is not available yet.</body></html>', {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "s-maxage=21600, stale-while-revalidate",
          "x-shorted-document": "public-isr-v1",
          "x-nextjs-cache": "PRERENDER",
        },
      });
    }
    return new Response("unexpected", { status: 500 });
  });

  const ctx = makeCtx();
  const res = await worker.fetch(new Request("https://shorted.com.au/ownership"), baseEnv(), ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-shorted-web-origin"), "deephost");
  await ctx.flush();
  assert.equal(popStore.has("https://shorted-deephost-edge.internal/ownership"), false);
});

test("buildRevalidateMirrorUrl strips flush to avoid double Upstash scans while preserving shorts-data broad tag", () => {
  const ownership = buildRevalidateMirrorUrl(
    new URL("https://shorted.com.au/api/revalidate?path=/ownership&flush=ownership"),
    DEEPHOST,
  );
  assert.equal(ownership.mirrorUrl, `${DEEPHOST}/api/revalidate?path=%2Fownership`);
  assert.equal(ownership.hasTagOrPath, true);

  const shorts = buildRevalidateMirrorUrl(
    new URL("https://shorted.com.au/api/revalidate?flush=shorts"),
    DEEPHOST,
  );
  assert.equal(shorts.mirrorUrl, `${DEEPHOST}/api/revalidate?tag=shorts-data`);
  assert.equal(shorts.hasTagOrPath, true);

  const flushOnly = buildRevalidateMirrorUrl(
    new URL("https://shorted.com.au/api/revalidate?flush=ownership"),
    DEEPHOST,
  );
  assert.equal(flushOnly.hasTagOrPath, false);
});

test("POST /api/revalidate mirrors 2xx invalidations across Vercel and DeepHost, evicts PoP cache, and never mirrors 401", async (t) => {
  resetWebOriginRouterState();
  const popStore = new Map([
    ["https://shorted-deephost-edge.internal/ownership", new Response("<html>stale</html>", { status: 200 })],
  ]);
  const prevCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async (key) => popStore.get(typeof key === "string" ? key : key.url)?.clone(),
      put: async (key, resp) => popStore.set(typeof key === "string" ? key : key.url, resp.clone()),
      delete: async (key) => popStore.delete(typeof key === "string" ? key : key.url),
    },
  };
  t.after(() => {
    globalThis.caches = prevCaches;
  });

  let flagEnabled = false;
  let primaryStatus = 200;
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith(FLAGGR_URL)) {
      return new Response(
        JSON.stringify({
          flags: [{ key: "shorted-web-deephost-primary", enabled: flagEnabled, defaultValue: flagEnabled, overrides: [], targeting: [] }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    const headers = new Headers(init?.headers || (typeof input !== "string" ? input.headers : undefined));
    const method = init?.method || (typeof input !== "string" ? input.method : "GET");
    calls.push({ url, method, secret: headers.get("x-revalidate-secret") });
    return new Response(JSON.stringify({ revalidated: primaryStatus === 200 }), {
      status: primaryStatus,
      headers: { "content-type": "application/json" },
    });
  });

  // 1. Flag OFF (Vercel primary) + 200 OK -> mirrors to DeepHost (without flush=) and evicts PoP cache
  const ctx1 = makeCtx();
  const r1 = await worker.fetch(
    new Request("https://shorted.com.au/api/revalidate?path=/ownership&flush=ownership", {
      method: "POST",
      headers: { "x-revalidate-secret": "top-secret" },
    }),
    baseEnv(),
    ctx1,
  );
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get("x-shorted-web-origin"), "vercel");
  await ctx1.flush();
  assert.equal(popStore.has("https://shorted-deephost-edge.internal/ownership"), false);
  const dhMirror = calls.find((c) => c.url.startsWith(`${DEEPHOST}/api/revalidate`));
  assert.ok(dhMirror, `expected DeepHost mirror call, got ${JSON.stringify(calls)}`);
  assert.equal(dhMirror.url, `${DEEPHOST}/api/revalidate?path=%2Fownership`);
  assert.equal(dhMirror.secret, "top-secret");

  // 2. Flag ON (DeepHost primary) + 200 OK -> mirrors to Vercel hot standby
  resetWebOriginRouterState();
  popStore.clear();
  calls.length = 0;
  flagEnabled = true;
  const ctx2 = makeCtx();
  const r2 = await worker.fetch(
    new Request("https://shorted.com.au/api/revalidate?path=/shorts/BHP", {
      method: "POST",
      headers: { "x-revalidate-secret": "top-secret" },
    }),
    baseEnv(),
    ctx2,
  );
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get("x-shorted-web-origin"), "deephost");
  await ctx2.flush();
  const vcMirror = calls.find((c) => c.url === "https://shorted.com.au/api/revalidate?path=/shorts/BHP");
  assert.ok(vcMirror, `expected Vercel mirror call, got ${JSON.stringify(calls)}`);
  assert.equal(vcMirror.secret, "top-secret");

  // 3. 401 Unauthorized on primary -> NEVER mirrors and NEVER evicts PoP cache
  resetWebOriginRouterState();
  popStore.clear();
  calls.length = 0;
  flagEnabled = false;
  primaryStatus = 401;
  popStore.set("https://shorted-deephost-edge.internal/ownership", new Response("<html>keep</html>", { status: 200 }));
  const ctx3 = makeCtx();
  const r3 = await worker.fetch(
    new Request("https://shorted.com.au/api/revalidate?path=/ownership", {
      method: "POST",
      headers: { "x-revalidate-secret": "wrong" },
    }),
    baseEnv(),
    ctx3,
  );
  assert.equal(r3.status, 401);
  await ctx3.flush();
  assert.equal(calls.filter((c) => c.url.startsWith(DEEPHOST)).length, 0);
  assert.equal(popStore.has("https://shorted-deephost-edge.internal/ownership"), true);
});

test("caches DeepHost x-nextjs-cache: STALE HTML with 60s TTL cap, caches 2.8 MiB /ownership HTML, and strips fill server-timing on edge hits", async (t) => {
  resetWebOriginRouterState();
  const popStore = new Map();
  const prevCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async (key) => popStore.get(typeof key === "string" ? key : key.url)?.clone(),
      put: async (key, resp) => popStore.set(typeof key === "string" ? key : key.url, resp.clone()),
      delete: async (key) => popStore.delete(typeof key === "string" ? key : key.url),
    },
  };
  t.after(() => {
    globalThis.caches = prevCaches;
  });

  const bigOwnershipHtml = "<!doctype html><html><body>" + "x".repeat(2_800_000) + "</body></html>";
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
    if (url.endsWith("/ownership")) {
      return new Response(bigOwnershipHtml, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "s-maxage=21600, stale-while-revalidate=31514400",
          "x-nextjs-cache": "HIT",
          "x-shorted-document": "public-isr-v1",
        },
      });
    }
    return new Response("<!doctype html><html><body>stale-but-valid</body></html>", {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "s-maxage=3600, stale-while-revalidate=31532400",
        "x-nextjs-cache": "STALE",
        "x-shorted-document": "public-stock-isr-v1",
      },
    });
  });

  // 1. STALE response caches with capped max-age=60 and strips fill server-timing
  const ctx1 = makeCtx();
  const r1 = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), baseEnv(), ctx1);
  assert.equal(r1.headers.get("x-shorted-web-origin"), "deephost");
  await ctx1.flush();
  const storedStale = popStore.get("https://shorted-deephost-edge.internal/shorts/BHP");
  assert.ok(storedStale, "STALE DeepHost HTML should populate PoP cache");
  assert.equal(storedStale.headers.get("cache-control"), "public, max-age=60");
  assert.equal(storedStale.headers.get("server-timing"), null);

  // Subsequent request hits PoP cache with clean server-timing (no stale fill metric)
  const ctx2 = makeCtx();
  const r2 = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP"), baseEnv(), ctx2);
  assert.equal(r2.headers.get("x-shorted-web-origin"), "deephost-edge-hit");
  assert.match(r2.headers.get("server-timing") ?? "", /^web;desc="deephost-edge-hit";dur=\d+$/);

  // 2. 2.8 MiB /ownership HTML fits under the 4 MiB cap
  const ctx3 = makeCtx();
  const r3 = await worker.fetch(new Request("https://shorted.com.au/ownership"), baseEnv(), ctx3);
  assert.equal(r3.headers.get("x-shorted-web-origin"), "deephost");
  await ctx3.flush();
  assert.ok(popStore.has("https://shorted-deephost-edge.internal/ownership"), "2.8 MiB /ownership HTML should cache");
});

test("caches /_next/image by negotiated Accept format and OG cards even for signed-in visitors, without caching signed-in HTML", async (t) => {
  resetWebOriginRouterState();
  const popStore = new Map();
  const prevCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async (key) => popStore.get(typeof key === "string" ? key : key.url)?.clone(),
      put: async (key, resp) => popStore.set(typeof key === "string" ? key : key.url, resp.clone()),
      delete: async (key) => popStore.delete(typeof key === "string" ? key : key.url),
    },
  };
  t.after(() => {
    globalThis.caches = prevCaches;
  });

  let imageOriginCalls = 0;
  let ogOriginCalls = 0;
  let htmlOriginCalls = 0;
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith(FLAGGR_URL)) {
      return new Response(
        JSON.stringify({
          flags: [{ key: "shorted-web-deephost-primary", enabled: true, defaultValue: true, overrides: [], targeting: [] }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/_next/image")) {
      imageOriginCalls += 1;
      const accept = new Headers(init?.headers).get("accept") ?? "";
      const isAvif = accept.includes("image/avif");
      return new Response(isAvif ? "avif-bytes" : "webp-bytes", {
        status: 200,
        headers: {
          "content-type": isAvif ? "image/avif" : "image/webp",
          "cache-control": "public, max-age=2592000, must-revalidate",
          vary: "Accept",
          "server-timing": "dh-upstream;dur=42.1",
        },
      });
    }
    if (url.endsWith("/opengraph-image")) {
      ogOriginCalls += 1;
      return new Response("png-bytes", {
        status: 200,
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=86400",
        },
      });
    }
    htmlOriginCalls += 1;
    return new Response("<!doctype html><html><body>signed-in-html</body></html>", {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, s-maxage=3600",
        "x-nextjs-cache": "HIT",
        "x-shorted-document": "public-stock-isr-v1",
      },
    });
  });

  const signedInCookie = "__Secure-authjs.session-token=secret-session-jwt";

  // 1. Signed-in AVIF request populates AVIF cache key
  const ctx1 = makeCtx();
  const imgAvif1 = await worker.fetch(
    new Request("https://shorted.com.au/_next/image?url=%2Flogos%2FBHP.png&w=64&q=75", {
      headers: { cookie: signedInCookie, accept: "image/avif,image/webp,*/*" },
    }),
    baseEnv(),
    ctx1,
  );
  assert.equal(imgAvif1.headers.get("x-shorted-web-origin"), "deephost");
  assert.equal(await imgAvif1.text(), "avif-bytes");
  await ctx1.flush();

  // 2. Second signed-in AVIF request hits PoP edge cache with Vary: Accept and clean Server-Timing
  const ctx2 = makeCtx();
  const imgAvif2 = await worker.fetch(
    new Request("https://shorted.com.au/_next/image?url=%2Flogos%2FBHP.png&w=64&q=75", {
      headers: { cookie: signedInCookie, accept: "image/avif,image/webp,*/*" },
    }),
    baseEnv(),
    ctx2,
  );
  assert.equal(imgAvif2.headers.get("x-shorted-web-origin"), "deephost-edge-hit");
  assert.equal(imgAvif2.headers.get("content-type"), "image/avif");
  assert.equal(imgAvif2.headers.get("vary"), "Accept");
  assert.match(imgAvif2.headers.get("server-timing") ?? "", /^web;desc="deephost-edge-hit";dur=\d+$/);
  assert.equal(await imgAvif2.text(), "avif-bytes");
  assert.equal(imageOriginCalls, 1);

  // 3. WebP-only browser gets its own cache key (no AVIF poisoning)
  const ctx3 = makeCtx();
  const imgWebp = await worker.fetch(
    new Request("https://shorted.com.au/_next/image?url=%2Flogos%2FBHP.png&w=64&q=75", {
      headers: { cookie: signedInCookie, accept: "image/webp,image/png,*/*" },
    }),
    baseEnv(),
    ctx3,
  );
  assert.equal(imgWebp.headers.get("x-shorted-web-origin"), "deephost");
  assert.equal(imgWebp.headers.get("content-type"), "image/webp");
  assert.equal(await imgWebp.text(), "webp-bytes");
  assert.equal(imageOriginCalls, 2);
  await ctx3.flush();

  // 4. Signed-in OG card caches at PoP
  const ctx4 = makeCtx();
  const og1 = await worker.fetch(
    new Request("https://shorted.com.au/shorts/BHP/opengraph-image", { headers: { cookie: signedInCookie } }),
    baseEnv(),
    ctx4,
  );
  assert.equal(og1.headers.get("x-shorted-web-origin"), "deephost");
  await ctx4.flush();
  const ctx5 = makeCtx();
  const og2 = await worker.fetch(
    new Request("https://shorted.com.au/shorts/BHP/opengraph-image", { headers: { cookie: signedInCookie } }),
    baseEnv(),
    ctx5,
  );
  assert.equal(og2.headers.get("x-shorted-web-origin"), "deephost-edge-hit");
  assert.equal(ogOriginCalls, 1);

  // 5. Signed-in HTML STILL never caches at PoP
  const ctx6 = makeCtx();
  const html1 = await worker.fetch(
    new Request("https://shorted.com.au/shorts/BHP", { headers: { cookie: signedInCookie } }),
    baseEnv(),
    ctx6,
  );
  assert.equal(html1.headers.get("x-shorted-web-origin"), "deephost");
  await ctx6.flush();
  const ctx7 = makeCtx();
  const html2 = await worker.fetch(
    new Request("https://shorted.com.au/shorts/BHP", { headers: { cookie: signedInCookie } }),
    baseEnv(),
    ctx7,
  );
  assert.equal(html2.headers.get("x-shorted-web-origin"), "deephost");
  assert.equal(htmlOriginCalls, 2);
});

test("strips tracking query params (utm_*, fbclid, gclid) for DeepHost HTML PoP caching while bypassing unknown params", async (t) => {
  resetWebOriginRouterState();
  const popStore = new Map();
  const prevCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async (key) => popStore.get(typeof key === "string" ? key : key.url)?.clone(),
      put: async (key, resp) => popStore.set(typeof key === "string" ? key : key.url, resp.clone()),
      delete: async (key) => popStore.delete(typeof key === "string" ? key : key.url),
    },
  };
  t.after(() => {
    globalThis.caches = prevCaches;
  });

  let originCalls = 0;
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
    originCalls += 1;
    return new Response("<!doctype html><html><body>BHP shorts</body></html>", {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, s-maxage=3600",
        "x-nextjs-cache": "HIT",
        "x-shorted-document": "public-stock-isr-v1",
      },
    });
  });

  // First visit with utm_source fills the canonical /shorts/BHP PoP entry.
  const ctx1 = makeCtx();
  const r1 = await worker.fetch(
    new Request("https://shorted.com.au/shorts/BHP?utm_source=twitter&utm_medium=social"),
    baseEnv(),
    ctx1,
  );
  assert.equal(r1.headers.get("x-shorted-web-origin"), "deephost");
  await ctx1.flush();

  // Subsequent visits with different tracking params or bare path hit the same PoP entry.
  for (const hitUrl of [
    "https://shorted.com.au/shorts/BHP",
    "https://shorted.com.au/shorts/BHP?fbclid=abc123&gclid=xyz",
  ]) {
    const ctxHit = makeCtx();
    const hit = await worker.fetch(new Request(hitUrl), baseEnv(), ctxHit);
    assert.equal(hit.headers.get("x-shorted-web-origin"), "deephost-edge-hit");
  }
  assert.equal(originCalls, 1);

  // Unknown functional query parameters still bypass PoP HTML cache.
  const ctxBypass = makeCtx();
  const bypass = await worker.fetch(
    new Request("https://shorted.com.au/shorts/BHP?period=1y"),
    baseEnv(),
    ctxBypass,
  );
  assert.equal(bypass.headers.get("x-shorted-web-origin"), "deephost");
  assert.equal(originCalls, 2);
});

test("proactively refreshes near-expiry DeepHost HTML in background with singleflight deduplication", async (t) => {
  resetWebOriginRouterState();
  const popStore = new Map();
  const prevCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async (key) => popStore.get(typeof key === "string" ? key : key.url)?.clone(),
      put: async (key, resp) => popStore.set(typeof key === "string" ? key : key.url, resp.clone()),
      delete: async (key) => popStore.delete(typeof key === "string" ? key : key.url),
    },
  };
  t.after(() => {
    globalThis.caches = prevCaches;
  });

  // Seed a near-expiry cached HTML entry (x-dh-refresh-after in the past).
  popStore.set(
    "https://shorted-deephost-edge.internal/reports",
    new Response("<!doctype html><html><body>v1</body></html>", {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=3600",
        "x-dh-refresh-after": String(Date.now() - 1000),
      },
    }),
  );

  let originFills = 0;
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
    originFills += 1;
    await new Promise((r) => setTimeout(r, 15));
    return new Response("<!doctype html><html><body>v2-fresh</body></html>", {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, s-maxage=3600",
        "x-nextjs-cache": "HIT",
        "x-shorted-document": "public-isr-v1",
      },
    });
  });

  // Two concurrent requests hit the near-expiry entry -> both return v1 immediately,
  // internal header is stripped, and only ONE background origin fill runs.
  const ctxA = makeCtx();
  const ctxB = makeCtx();
  const [resA, resB] = await Promise.all([
    worker.fetch(new Request("https://shorted.com.au/reports"), baseEnv(), ctxA),
    worker.fetch(new Request("https://shorted.com.au/reports"), baseEnv(), ctxB),
  ]);
  assert.equal(resA.headers.get("x-shorted-web-origin"), "deephost-edge-hit");
  assert.equal(resB.headers.get("x-shorted-web-origin"), "deephost-edge-hit");
  assert.equal(resA.headers.get("x-dh-refresh-after"), null);
  assert.equal(await resA.text(), "<!doctype html><html><body>v1</body></html>");
  assert.equal(await resB.text(), "<!doctype html><html><body>v1</body></html>");

  await Promise.all([ctxA.flush(), ctxB.flush()]);
  assert.equal(originFills, 1);

  // Next request immediately gets the refreshed v2-fresh HTML from PoP cache!
  const ctxC = makeCtx();
  const resC = await worker.fetch(new Request("https://shorted.com.au/reports"), baseEnv(), ctxC);
  assert.equal(resC.headers.get("x-shorted-web-origin"), "deephost-edge-hit");
  assert.equal(await resC.text(), "<!doctype html><html><body>v2-fresh</body></html>");
  assert.equal(originFills, 1);
});
