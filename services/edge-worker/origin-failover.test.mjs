import assert from "node:assert/strict";
import test from "node:test";

import worker, {
  HOT_CACHE_MAX_ENTRY_BYTES,
  HOT_CACHE_MAX_TOTAL_BYTES,
  SHORTS_VKE_ADMIN_TIMEOUT_MS,
  SHORTS_VKE_BREAKER_THRESHOLD,
  SHORTS_VKE_MCP_TIMEOUT_MS,
  SHORTS_VKE_MUTATION_TIMEOUT_MS,
  SHORTS_VKE_READ_TIMEOUT_MS,
  extractShortsVkeFlaggrContext,
  filterRequestHeaders,
  getHotCacheStats,
  getShortsPrimaryBreakerState,
  isShortsReadIdempotent,
  parseShortsPrimaryTimeoutMs,
  resetHotCacheForTests,
  resetShortsPrimaryBreaker,
  resetShortsVkeFlagCache,
  shouldFailoverShortsError,
  shouldFailoverShortsResponse,
} from "./worker.js";

const CLOUDRUN_ORIGIN = "https://shorts-cloudrun.test";
const VKE_ORIGIN = "https://origin-vke.shorted.com.au";

function vkeEnv(overrides = {}) {
  return {
    SHORTS_API_ORIGIN: CLOUDRUN_ORIGIN,
    SHORTS_API_PRIMARY_ORIGIN: VKE_ORIGIN,
    SHORTS_VKE_PRIMARY_ENABLED: "true",
    VKE_ORIGIN_ACCESS_CLIENT_ID: "vke-id-123",
    VKE_ORIGIN_ACCESS_CLIENT_SECRET: "vke-secret-456",
    SHORTS_VKE_PRIMARY_TIMEOUT_MS: "200",
    EDGE_ANALYTICS_SAMPLE_RATE: "0",
    ...overrides,
  };
}

function makeCtx() {
  return { waitUntil() {} };
}

function withMockFetch(handler, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  resetShortsPrimaryBreaker();
  resetShortsVkeFlagCache();
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = originalFetch;
      resetShortsPrimaryBreaker();
      resetShortsVkeFlagCache();
    });
}

test("filterRequestHeaders strips spoofed CF-Access headers", () => {
  const h = new Headers({
    "CF-Access-Client-Id": "attacker-id",
    "CF-Access-Client-Secret": "attacker-secret",
    "Content-Type": "application/json",
  });
  const filtered = filterRequestHeaders(h);
  assert.equal(filtered.get("cf-access-client-id"), null);
  assert.equal(filtered.get("cf-access-client-secret"), null);
  assert.equal(filtered.get("content-type"), "application/json");
});

test("isShortsReadIdempotent distinguishes public read RPCs and GETs from mutations", () => {
  assert.equal(isShortsReadIdempotent("GET", "/health"), true);
  assert.equal(isShortsReadIdempotent("HEAD", "/health"), true);
  assert.equal(
    isShortsReadIdempotent("POST", "/shorts.v1alpha1.ShortedStocksService/GetTopShorts"),
    true,
  );
  assert.equal(
    isShortsReadIdempotent("POST", "/shorts.v1alpha1.ShortedStocksService/CreateAlertMonitor"),
    false,
  );
  assert.equal(isShortsReadIdempotent("POST", "/api/stripe/webhook"), false);
});

test("shouldFailoverShortsResponse never masks app errors carrying X-Shorted-Build", () => {
  const app503 = new Response("db down", {
    status: 503,
    headers: { "X-Shorted-Build": "main-abc12345" },
  });
  assert.equal(shouldFailoverShortsResponse(app503, true), false);
  assert.equal(shouldFailoverShortsResponse(app503, false), false);

  const tunnel530 = new Response("tunnel unreachable", { status: 530 });
  assert.equal(shouldFailoverShortsResponse(tunnel530, true), true);
  assert.equal(shouldFailoverShortsResponse(tunnel530, false), true);

  const gateway524 = new Response("origin timeout", { status: 524 });
  assert.equal(shouldFailoverShortsResponse(gateway524, true), true);
  assert.equal(shouldFailoverShortsResponse(gateway524, false), false);
});

test("shouldFailoverShortsError fails over reads only on transport errors", () => {
  assert.equal(shouldFailoverShortsError(new TypeError("network failed"), true), true);
  assert.equal(shouldFailoverShortsError(new TypeError("network failed"), false), false);
});

test("VKE primary serves healthy Shorts requests and injects Access headers only on VKE", async () => {
  const calls = [];
  await withMockFetch(async (url, init) => {
    calls.push({
      url: String(url),
      id: init.headers.get("CF-Access-Client-Id"),
      secret: init.headers.get("CF-Access-Client-Secret"),
    });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-Shorted-Build": "main-11111111" },
    });
  }, async () => {
    const req = new Request("https://api.shorted.com.au/health", {
      method: "GET",
      headers: { "CF-Access-Client-Id": "spoofed" },
    });
    const resp = await worker.fetch(req, vkeEnv(), makeCtx());
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${VKE_ORIGIN}/health`);
    assert.equal(calls[0].id, "vke-id-123");
    assert.equal(calls[0].secret, "vke-secret-456");
  });
});

test("read RPC fails over seamlessly to Cloud Run on 530 tunnel error with replayed body and no Access headers", async () => {
  const calls = [];
  await withMockFetch(async (url, init) => {
    const bodyText = init.body ? new TextDecoder().decode(init.body) : "";
    calls.push({
      url: String(url),
      bodyText,
      id: init.headers.get("CF-Access-Client-Id"),
      secret: init.headers.get("CF-Access-Client-Secret"),
    });
    if (String(url).startsWith(VKE_ORIGIN)) {
      return new Response("Cloudflare Tunnel error 1033", { status: 530 });
    }
    return new Response(JSON.stringify({ stocks: ["BHP"] }), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-Shorted-Build": "main-11111111" },
    });
  }, async () => {
    const req = new Request(
      "https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/GetTopShorts",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer user-jwt", // bypass edge cache to hit origin
        },
        body: JSON.stringify({ period: "1M", limit: 10 }),
      },
    );
    const resp = await worker.fetch(req, vkeEnv(), makeCtx());
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "cloudrun-fallback");
    assert.equal(resp.headers.get("X-Shorted-Failover-Reason"), "status-530");
    assert.deepEqual(await resp.json(), { stocks: ["BHP"] });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, `${VKE_ORIGIN}/shorts.v1alpha1.ShortedStocksService/GetTopShorts`);
    assert.equal(calls[0].id, "vke-id-123");
    assert.equal(calls[1].url, `${CLOUDRUN_ORIGIN}/shorts.v1alpha1.ShortedStocksService/GetTopShorts`);
    assert.equal(calls[1].bodyText, JSON.stringify({ period: "1M", limit: 10 }));
    assert.equal(calls[1].id, null, "Access client ID must never leak to Cloud Run");
    assert.equal(calls[1].secret, null, "Access client secret must never leak to Cloud Run");
  });
});

test("app-level 503 with X-Shorted-Build does not fail over or trip breaker", async () => {
  const calls = [];
  await withMockFetch(async (url) => {
    calls.push(String(url));
    return new Response("app overloaded", {
      status: 503,
      headers: { "X-Shorted-Build": "main-11111111" },
    });
  }, async () => {
    const req = new Request("https://api.shorted.com.au/health", { method: "GET" });
    const resp = await worker.fetch(req, vkeEnv(), makeCtx());
    assert.equal(resp.status, 503);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(calls.length, 1);
    assert.equal(getShortsPrimaryBreakerState().failures, 0);
  });
});

test("mutation POST fails over on 530 pre-dispatch error but does not retry on 524 mid-flight timeout", async () => {
  const calls = [];
  await withMockFetch(async (url) => {
    calls.push(String(url));
    if (String(url).startsWith(VKE_ORIGIN)) {
      return new Response("origin timed out", { status: 524 });
    }
    return new Response(JSON.stringify({ created: true }), { status: 200 });
  }, async () => {
    const req = new Request(
      "https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/CreateAlertMonitor",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer jwt" },
        body: JSON.stringify({ stock: "CBA" }),
      },
    );
    const resp = await worker.fetch(req, vkeEnv(), makeCtx());
    assert.equal(resp.status, 524);
    assert.equal(calls.length, 1, "mutation must not retry on ambiguous 524 timeout");
  });

  const calls530 = [];
  await withMockFetch(async (url) => {
    calls530.push(String(url));
    if (String(url).startsWith(VKE_ORIGIN)) {
      return new Response("tunnel down", { status: 530 });
    }
    return new Response(JSON.stringify({ created: true }), { status: 200 });
  }, async () => {
    const req = new Request(
      "https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/CreateAlertMonitor",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer jwt" },
        body: JSON.stringify({ stock: "CBA" }),
      },
    );
    const resp = await worker.fetch(req, vkeEnv(), makeCtx());
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "cloudrun-fallback");
    assert.equal(calls530.length, 2);
  });
});

test("circuit breaker opens after threshold failures and routes straight to Cloud Run without hitting VKE", async () => {
  const calls = [];
  await withMockFetch(async (url) => {
    calls.push(String(url));
    if (String(url).startsWith(VKE_ORIGIN)) {
      return new Response("tunnel down", { status: 530 });
    }
    return new Response("ok", { status: 200 });
  }, async () => {
    for (let i = 0; i < SHORTS_VKE_BREAKER_THRESHOLD; i++) {
      const resp = await worker.fetch(
        new Request("https://api.shorted.com.au/health"),
        vkeEnv(),
        makeCtx(),
      );
      assert.equal(resp.status, 200);
      assert.equal(resp.headers.get("X-Shorted-Origin"), "cloudrun-fallback");
    }
    assert.equal(getShortsPrimaryBreakerState().open, true);

    calls.length = 0;
    const resp = await worker.fetch(
      new Request(
        "https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/CreateAlertMonitor",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer jwt" },
          body: JSON.stringify({ stock: "CBA" }),
        },
      ),
      vkeEnv(),
      makeCtx(),
    );
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "cloudrun-circuit-open");
    assert.equal(resp.headers.get("X-Shorted-Failover-Reason"), "circuit-open");
    assert.deepEqual(calls, [
      `${CLOUDRUN_ORIGIN}/shorts.v1alpha1.ShortedStocksService/CreateAlertMonitor`,
    ]);
  });
});

test("when SHORTS_VKE_PRIMARY_ENABLED is false, requests go straight to Cloud Run", async () => {
  const calls = [];
  await withMockFetch(async (url, init) => {
    calls.push({ url: String(url), id: init.headers.get("CF-Access-Client-Id") });
    return new Response("ok", { status: 200 });
  }, async () => {
    const resp = await worker.fetch(
      new Request("https://api.shorted.com.au/health"),
      vkeEnv({ SHORTS_VKE_PRIMARY_ENABLED: "false" }),
      makeCtx(),
    );
    assert.equal(resp.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${CLOUDRUN_ORIGIN}/health`);
    assert.equal(calls[0].id, null);
  });
});

test("Flaggr flag true enables VKE primary dynamically and caches within TTL", async () => {
  const flaggrCalls = [];
  const originCalls = [];
  await withMockFetch(async (url, init) => {
    const u = String(url);
    if (u.startsWith("https://flaggr.test/api/sdk/v1/flags")) {
      return new Response("not found", { status: 404 });
    }
    if (u === "https://flaggr.test/api/flags/evaluate") {
      flaggrCalls.push({
        auth: init.headers.Authorization || (init.headers.get && init.headers.get("Authorization")),
        body: JSON.parse(init.body),
      });
      return new Response(JSON.stringify({ value: true, reason: "TARGETING_MATCH" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    originCalls.push(u);
    return new Response("ok", { status: 200, headers: { "X-Shorted-Build": "main-11111111" } });
  }, async () => {
    const env = vkeEnv({
      SHORTS_VKE_PRIMARY_ENABLED: "false",
      FLAGGR_API_URL: "https://flaggr.test",
      FLAGGR_API_KEY: "fgr_secret_token",
      FLAGGR_SERVICE_ID: "svc-shorted",
      FLAGGR_ENVIRONMENT: "production",
    });

    const resp1 = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, makeCtx());
    const resp2 = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, makeCtx());
    assert.equal(resp1.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(resp2.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(flaggrCalls.length, 1, "second call inside TTL must reuse in-isolate cache");
    assert.equal(flaggrCalls[0].auth, "Bearer fgr_secret_token");
    assert.equal(flaggrCalls[0].body.flagKey, "shorts-api-vke-primary");
    assert.equal(flaggrCalls[0].body.serviceId, "svc-shorted");
    assert.equal(flaggrCalls[0].body.environment, "production");
    assert.equal(flaggrCalls[0].body.defaultValue, false);
    assert.deepEqual(originCalls, [`${VKE_ORIGIN}/health`, `${VKE_ORIGIN}/health`]);
  });
});

test("Flaggr flag false acts as instant kill switch routing back to Cloud Run", async () => {
  const originCalls = [];
  await withMockFetch(async (url) => {
    const u = String(url);
    if (u.startsWith("https://flaggr.test/api/sdk/v1/flags")) {
      return new Response("not found", { status: 404 });
    }
    if (u === "https://flaggr.test/api/flags/evaluate") {
      return new Response(JSON.stringify({ value: false, reason: "STATIC" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    originCalls.push(u);
    return new Response("ok", { status: 200 });
  }, async () => {
    const env = vkeEnv({
      SHORTS_VKE_PRIMARY_ENABLED: "true",
      FLAGGR_API_URL: "https://flaggr.test",
      FLAGGR_API_KEY: "fgr_secret_token",
      FLAGGR_SERVICE_ID: "svc-shorted",
    });
    const resp = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, makeCtx());
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "cloudrun");
    assert.deepEqual(originCalls, [`${CLOUDRUN_ORIGIN}/health`]);
  });
});

test("Flaggr outage fails safe to static SHORTS_VKE_PRIMARY_ENABLED default without failing request", async () => {
  const originCalls = [];
  await withMockFetch(async (url) => {
    const u = String(url);
    if (u.startsWith("https://flaggr.test/api/sdk/v1/flags")) {
      return new Response("not found", { status: 404 });
    }
    if (u === "https://flaggr.test/api/flags/evaluate") {
      return new Response("flaggr unavailable", { status: 503 });
    }
    originCalls.push(u);
    return new Response("ok", { status: 200 });
  }, async () => {
    const env = vkeEnv({
      SHORTS_VKE_PRIMARY_ENABLED: "false",
      FLAGGR_API_URL: "https://flaggr.test",
      FLAGGR_API_KEY: "fgr_secret_token",
      FLAGGR_SERVICE_ID: "svc-shorted",
    });
    const resp = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, makeCtx());
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "cloudrun");
    assert.deepEqual(originCalls, [`${CLOUDRUN_ORIGIN}/health`]);
  });
});

function fakeJwt(payload) {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj))
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(payload)}.sig`;
}

test("per-user Flaggr targeting routes only targeted user / canary header to VKE while others stay on Cloud Run", async () => {
  const evaluatedContexts = [];
  const originCalls = [];
  await withMockFetch(async (url, init) => {
    const u = String(url);
    if (u.startsWith("https://flaggr.test/api/sdk/v1/flags")) {
      return new Response("not found", { status: 404 });
    }
    if (u === "https://flaggr.test/api/flags/evaluate") {
      const parsed = JSON.parse(init.body);
      evaluatedContexts.push(parsed.context);
      const targeted =
        parsed.context?.targetingKey === "JhKP8T9HoITH07eNBs4BOidsszP2" ||
        parsed.context?.email === "ben@shorted.com.au" ||
        parsed.context?.targetingKey === "ben-canary";
      return new Response(JSON.stringify({ value: targeted, reason: targeted ? "TARGETING_MATCH" : "DEFAULT" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    originCalls.push({ url: u, canaryHeader: init.headers.get("x-shorted-vke-target") });
    return new Response("ok", { status: 200, headers: { "X-Shorted-Build": "main-11111111" } });
  }, async () => {
    const env = vkeEnv({
      SHORTS_VKE_PRIMARY_ENABLED: "false",
      FLAGGR_API_URL: "https://flaggr.test",
      FLAGGR_API_KEY: "fgr_secret_token",
      FLAGGR_SERVICE_ID: "svc-shorted",
    });

    // 1. Anonymous user -> Cloud Run
    const anonResp = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, makeCtx());
    assert.equal(anonResp.headers.get("X-Shorted-Origin"), "cloudrun");

    // 2. Targeted authenticated user (JWT sub + email) -> VKE
    const benResp = await worker.fetch(
      new Request("https://api.shorted.com.au/health", {
        headers: { Authorization: `Bearer ${fakeJwt({ sub: "JhKP8T9HoITH07eNBs4BOidsszP2", email: "ben@shorted.com.au" })}` },
      }),
      env,
      makeCtx(),
    );
    assert.equal(benResp.headers.get("X-Shorted-Origin"), "vke");

    // 3. Other authenticated user -> Cloud Run
    const otherResp = await worker.fetch(
      new Request("https://api.shorted.com.au/health", {
        headers: { Authorization: `Bearer ${fakeJwt({ sub: "other-user-999", email: "other@example.com" })}` },
      }),
      env,
      makeCtx(),
    );
    assert.equal(otherResp.headers.get("X-Shorted-Origin"), "cloudrun");

    // 4. Canary header -> VKE (and header stripped before reaching origin)
    const canaryResp = await worker.fetch(
      new Request("https://api.shorted.com.au/health", {
        headers: { "X-Shorted-Vke-Target": "ben-canary" },
      }),
      env,
      makeCtx(),
    );
    assert.equal(canaryResp.headers.get("X-Shorted-Origin"), "vke");

    assert.equal(evaluatedContexts.length, 4);
    assert.equal(evaluatedContexts[1].userId, "JhKP8T9HoITH07eNBs4BOidsszP2");
    assert.equal(evaluatedContexts[1].email, "ben@shorted.com.au");
    assert.equal(evaluatedContexts[3].canaryTarget, "ben-canary");
    assert.deepEqual(
      originCalls.map((c) => c.url),
      [
        `${CLOUDRUN_ORIGIN}/health`,
        `${VKE_ORIGIN}/health`,
        `${CLOUDRUN_ORIGIN}/health`,
        `${VKE_ORIGIN}/health`,
      ],
    );
    assert.equal(originCalls[3].canaryHeader, null, "canary header must be stripped before reaching origin");
  });
});

test("extractShortsVkeFlaggrContext handles malformed bearer tokens safely", () => {
  const ctx = extractShortsVkeFlaggrContext(
    new Request("https://api.shorted.com.au/health", {
      headers: { Authorization: "Bearer not-a-jwt" },
    }),
  );
  assert.equal(ctx.targetingKey, "edge-worker");
});

test("VKE origin responses strip Cloudflare Access CF_Authorization cookie while preserving app cookies", async () => {
  const env = vkeEnv();
  await withMockFetch(async () => {
    const headers = new Headers({
      "Content-Type": "text/plain",
      "X-Shorted-Build": "vke-abc123",
    });
    headers.append(
      "Set-Cookie",
      "CF_Authorization=eyJhbGciOiJSUzI1NiJ9.internal; Path=/; Secure; HttpOnly",
    );
    headers.append("Set-Cookie", "shorted_pref=dark; Path=/; Secure");
    return new Response("OK", { status: 200, headers });
  }, async () => {
    const resp = await worker.fetch(
      new Request("https://api.shorted.com.au/health"),
      env,
      makeCtx(),
    );
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "vke");
    const cookies = resp.headers.getSetCookie();
    assert.deepEqual(cookies, ["shorted_pref=dark; Path=/; Secure"]);
  });
});

test("Flaggr stale-while-revalidate returns cached value immediately and refreshes in background via ctx.waitUntil", async () => {
  const env = vkeEnv({
    SHORTS_VKE_PRIMARY_ENABLED: "false",
    FLAGGR_API_KEY: "fgr_test",
    FLAGGR_SERVICE_ID: "service-1792895635757",
    SHORTS_VKE_FLAGGR_TTL_MS: "10",
  });
  let flaggrCalls = 0;
  let flaggrValue = true;
  let resolveSecondFlaggr;
  const bgTasks = [];
  const swrCtx = {
    waitUntil(p) {
      bgTasks.push(p);
    },
  };

  await withMockFetch(async (url) => {
    const s = String(url);
    if (s.includes("/api/sdk/v1/flags")) {
      return new Response("not found", { status: 404 });
    }
    if (s.includes("/api/flags/evaluate")) {
      flaggrCalls += 1;
      if (flaggrCalls === 1) {
        return new Response(JSON.stringify({ value: flaggrValue }), { status: 200 });
      }
      // Second refresh resolves asynchronously after caller already got its response
      return new Promise((resolve) => {
        resolveSecondFlaggr = () => resolve(new Response(JSON.stringify({ value: flaggrValue }), { status: 200 }));
      });
    }
    return new Response("OK", {
      status: 200,
      headers: { "X-Shorted-Build": "vke-123" },
    });
  }, async () => {
    // 1. Cold isolate awaits initial Flaggr evaluation -> VKE
    const r1 = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, swrCtx);
    assert.equal(r1.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(flaggrCalls, 1);

    // Wait past 10ms TTL so cached value is stale (< 5m max stale)
    await new Promise((r) => setTimeout(r, 20));
    flaggrValue = false;

    // 2. Stale cache hit must return IMMEDIATELY without waiting on resolveSecondFlaggr
    const r2 = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, swrCtx);
    assert.equal(r2.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(flaggrCalls, 2);
    assert.ok(bgTasks.length >= 1, "expected background refresh scheduled on ctx.waitUntil");

    // Complete background Flaggr refresh -> cache updates to false
    resolveSecondFlaggr();
    await Promise.all(bgTasks);

    // 3. Subsequent request observes refreshed Flaggr kill-switch value (false -> cloudrun)
    const r3 = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, swrCtx);
    assert.equal(r3.headers.get("X-Shorted-Origin"), "cloudrun");
  });
});

test("Flaggr edge snapshot evaluates multiple users locally with a single GET /api/sdk/v1/flags fetch", async () => {
  const env = vkeEnv({
    SHORTS_VKE_PRIMARY_ENABLED: "false",
    FLAGGR_API_KEY: "fgr_sdk_test",
    FLAGGR_SERVICE_ID: "service-1792895635757",
  });
  let snapshotFetches = 0;
  let remoteEvalCalls = 0;
  await withMockFetch(async (url) => {
    const s = String(url);
    if (s.includes("/api/sdk/v1/flags")) {
      snapshotFetches += 1;
      return new Response(JSON.stringify({
        version: "1",
        serviceId: "service-1792895635757",
        environment: "production",
        revision: "abcdef0123456789",
        flagCount: 1,
        flags: [
          {
            key: "shorts-api-vke-primary",
            type: "boolean",
            enabled: true,
            defaultValue: false,
            variants: [],
            targeting: [],
            overrides: [
              {
                name: "Owner canary",
                identifiers: ["ben-canary", "ben@shorted.com.au"],
                value: true,
                priority: 10,
              },
            ],
          },
        ],
      }), { status: 200, headers: { ETag: '"abcdef0123456789"' } });
    }
    if (s.includes("/api/flags/evaluate")) {
      remoteEvalCalls += 1;
    }
    return new Response("OK", { status: 200, headers: { "X-Shorted-Build": "vke-123" } });
  }, async () => {
    const r1 = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, makeCtx());
    const r2 = await worker.fetch(
      new Request("https://api.shorted.com.au/health", { headers: { "X-Shorted-Vke-Target": "ben-canary" } }),
      env,
      makeCtx(),
    );
    const r3 = await worker.fetch(
      new Request("https://api.shorted.com.au/health", { headers: { "X-Shorted-Vke-Target": "someone-else" } }),
      env,
      makeCtx(),
    );
    assert.equal(r1.headers.get("X-Shorted-Origin"), "cloudrun");
    assert.equal(r2.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(r3.headers.get("X-Shorted-Origin"), "cloudrun");
    assert.equal(snapshotFetches, 1, "snapshot should be fetched once and reused across all users");
    assert.equal(remoteEvalCalls, 0, "local snapshot eval must not hit /api/flags/evaluate");
  });
});

test("VKE failover emits a correlated flag error report to POST /api/sdk/v1/errors via ctx.waitUntil", async () => {
  const env = vkeEnv({
    SHORTS_VKE_PRIMARY_ENABLED: "true",
    FLAGGR_API_KEY: "fgr_sdk_test",
    FLAGGR_SERVICE_ID: "service-1792895635757",
  });
  const bgTasks = [];
  const ctx = { waitUntil(p) { bgTasks.push(p); } };
  const reportedErrors = [];

  await withMockFetch(async (url, init) => {
    const s = String(url);
    if (s.includes("/api/sdk/v1/flags")) {
      return new Response(JSON.stringify({
        version: "1",
        flags: [{ key: "shorts-api-vke-primary", type: "boolean", enabled: true, defaultValue: true, variants: [], targeting: [], overrides: [] }],
      }), { status: 200 });
    }
    if (s.includes("/api/sdk/v1/errors")) {
      reportedErrors.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ accepted: 1, rejected: 0, throttled: 0 }), { status: 202 });
    }
    if (s.startsWith(VKE_ORIGIN)) {
      return new Response("Tunnel down", { status: 530 });
    }
    return new Response("OK", { status: 200, headers: { "X-Shorted-Build": "cr-123" } });
  }, async () => {
    const resp = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, ctx);
    await Promise.all(bgTasks);
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "cloudrun-fallback");
    assert.equal(reportedErrors.length, 1);
    assert.equal(reportedErrors[0].flagKey, "shorts-api-vke-primary");
    assert.equal(reportedErrors[0].variant, "true");
    assert.equal(reportedErrors[0].statusCode, 530);
    assert.equal(reportedErrors[0].route, "/health");
  });
});

test("route-aware VKE timeouts give /api/admin/* 30s and /mcp* 90s while keeping public reads at 5s", () => {
  assert.equal(parseShortsPrimaryTimeoutMs({}, true, "/health"), SHORTS_VKE_READ_TIMEOUT_MS);
  assert.equal(parseShortsPrimaryTimeoutMs({}, true, "/mcp/catalog.json"), SHORTS_VKE_READ_TIMEOUT_MS);
  assert.equal(parseShortsPrimaryTimeoutMs({}, false, "/shorts.v1alpha1.ShortedStocksService/UpdateWatchlist"), SHORTS_VKE_MUTATION_TIMEOUT_MS);
  assert.equal(parseShortsPrimaryTimeoutMs({}, true, "/api/admin/jobs"), SHORTS_VKE_ADMIN_TIMEOUT_MS);
  assert.equal(parseShortsPrimaryTimeoutMs({}, true, "/api/admin/housing-crawl"), SHORTS_VKE_ADMIN_TIMEOUT_MS);
  assert.equal(parseShortsPrimaryTimeoutMs({}, false, "/mcp"), SHORTS_VKE_MCP_TIMEOUT_MS);
  assert.equal(parseShortsPrimaryTimeoutMs({}, false, "/mcp/admin"), SHORTS_VKE_MCP_TIMEOUT_MS);
  assert.equal(parseShortsPrimaryTimeoutMs({ SHORTS_VKE_ADMIN_TIMEOUT_MS: "45000" }, true, "/api/admin/jobs"), 45_000);
  assert.equal(parseShortsPrimaryTimeoutMs({ SHORTS_VKE_MCP_TIMEOUT_MS: "120000" }, false, "/mcp/admin"), 120_000);

  // MCP streamable endpoints are never treated as blindly replayable reads,
  // whereas static /mcp/catalog.json and /api/admin/* GETs remain idempotent.
  assert.equal(isShortsReadIdempotent("GET", "/mcp"), false);
  assert.equal(isShortsReadIdempotent("GET", "/mcp/admin"), false);
  assert.equal(isShortsReadIdempotent("POST", "/mcp/admin"), false);
  assert.equal(isShortsReadIdempotent("GET", "/mcp/catalog.json"), true);
  assert.equal(isShortsReadIdempotent("GET", "/api/admin/jobs"), true);
});

test("headers-only VKE timeout clears after response headers arrive so MCP SSE streams stay alive", async () => {
  const env = vkeEnv({ SHORTS_VKE_MCP_TIMEOUT_MS: "40" });
  let capturedSignal = null;

  await withMockFetch(async (url, init) => {
    if (String(url).startsWith(VKE_ORIGIN)) {
      capturedSignal = init.signal;
      return new Response("event: message\ndata: {}\n\n", {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream",
          "X-Shorted-Build": "vke-123",
        },
      });
    }
    throw new Error("should not hit fallback");
  }, async () => {
    const resp = await worker.fetch(
      new Request("https://api.shorted.com.au/mcp/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      }),
      env,
      makeCtx(),
    );
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "vke");
    assert.ok(capturedSignal, "VKE fetch should receive an AbortSignal");
    assert.equal(capturedSignal.aborted, false);
    // Wait past the 40ms headers timeout and verify the signal was cleared
    // rather than aborting the established SSE stream mid-flight.
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(capturedSignal.aborted, false, "SSE stream signal must NOT abort after headers arrived");
  });
});

test("slow /api/admin/* and /mcp/admin timeouts do not trip the global VKE circuit breaker", async () => {
  const env = vkeEnv({
    SHORTS_VKE_ADMIN_TIMEOUT_MS: "30",
    SHORTS_VKE_MCP_TIMEOUT_MS: "30",
  });

  await withMockFetch(async (url, init) => {
    if (String(url).startsWith(VKE_ORIGIN)) {
      return await new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          reject(init.signal.reason || new DOMException("aborted", "TimeoutError"));
        });
      });
    }
    return new Response(JSON.stringify({ jobs: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-Shorted-Build": "cr-123" },
    });
  }, async () => {
    for (let i = 0; i < SHORTS_VKE_BREAKER_THRESHOLD + 1; i++) {
      const r = await worker.fetch(new Request("https://api.shorted.com.au/api/admin/jobs"), env, makeCtx());
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("X-Shorted-Origin"), "cloudrun-fallback");
    }
    const state = getShortsPrimaryBreakerState();
    assert.equal(state.open, false, "admin timeouts must not open the global VKE circuit breaker");
    assert.equal(state.failures, 0);
  });
});

test("pre-dispatch tunnel 530 on /mcp/admin still fails over to Cloud Run and advances the breaker", async () => {
  const env = vkeEnv();
  await withMockFetch(async (url) => {
    if (String(url).startsWith(VKE_ORIGIN)) {
      return new Response("Tunnel down", { status: 530 });
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-Shorted-Build": "cr-123" },
    });
  }, async () => {
    const resp = await worker.fetch(
      new Request("https://api.shorted.com.au/mcp/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      }),
      env,
      makeCtx(),
    );
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("X-Shorted-Origin"), "cloudrun-fallback");
    assert.equal(getShortsPrimaryBreakerState().failures, 1);
  });
});

test("local snapshot evaluations flush batched counts to POST /api/sdk/v1/evaluations via ctx.waitUntil", async () => {
  const env = vkeEnv({
    SHORTS_VKE_PRIMARY_ENABLED: "true",
    FLAGGR_API_KEY: "fgr_sdk_test",
    FLAGGR_SERVICE_ID: "service-1792895635757",
    SHORTS_VKE_FLAGGR_EVAL_FLUSH_THRESHOLD: "3",
  });
  const bgTasks = [];
  const ctx = { waitUntil(p) { bgTasks.push(p); } };
  const evalBatches = [];

  await withMockFetch(async (url, init) => {
    const s = String(url);
    if (s.includes("/api/sdk/v1/flags")) {
      return new Response(JSON.stringify({
        version: "1",
        flags: [{
          key: "shorts-api-vke-primary",
          type: "boolean",
          enabled: true,
          defaultValue: false,
          variants: [],
          targeting: [],
          overrides: [{ name: "owner", identifiers: ["ben-canary"], value: true, priority: 10 }],
        }],
      }), { status: 200 });
    }
    if (s.includes("/api/sdk/v1/evaluations")) {
      evalBatches.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ accepted: 2, rejected: 0, totalEvaluations: 3 }), { status: 202 });
    }
    return new Response("OK", { status: 200, headers: { "X-Shorted-Build": "ok-1" } });
  }, async () => {
    await worker.fetch(new Request("https://api.shorted.com.au/health", { headers: { "X-Shorted-Vke-Target": "ben-canary" } }), env, ctx);
    await worker.fetch(new Request("https://api.shorted.com.au/health", { headers: { "X-Shorted-Vke-Target": "ben-canary" } }), env, ctx);
    assert.equal(evalBatches.length, 0, "should buffer below threshold");
    await worker.fetch(new Request("https://api.shorted.com.au/health", { headers: { "X-Shorted-Vke-Target": "other-user" } }), env, ctx);
    await Promise.all(bgTasks);
    assert.equal(evalBatches.length, 1, "should flush batched summaries once threshold is reached");
    assert.equal(evalBatches[0].serviceId, "service-1792895635757");
    const byVariant = Object.fromEntries(evalBatches[0].summaries.map((s) => [s.variant, s.count]));
    assert.deepEqual(byVariant, { true: 2, false: 1 });
  });
});

// What a rollout's error limit in Flaggr goes by: the checks that fell back because Flaggr could
// not be read, by snapshot or by asking it. Its own answers, "no such flag" included, are not.
async function countedByFlaggr(flaggr, run) {
  const env = vkeEnv({
    SHORTS_VKE_PRIMARY_ENABLED: "true",
    FLAGGR_API_KEY: "fgr_sdk_test",
    FLAGGR_SERVICE_ID: "service-1792895635757",
    SHORTS_VKE_FLAGGR_EVAL_FLUSH_THRESHOLD: "2",
    SHORTS_VKE_FLAGGR_TTL_MS: "1",
  });
  const tasks = [];
  const ctx = { waitUntil(p) { tasks.push(p); } };
  const batches = [];
  await withMockFetch(async (url, init) => {
    const s = String(url);
    if (s.includes("/api/sdk/v1/flags")) return flaggr.flags();
    if (s.includes("/api/flags/evaluate")) return flaggr.evaluate();
    if (s.includes("/api/sdk/v1/evaluations")) {
      batches.push(JSON.parse(init.body).summaries.map(({ variant, count, errors }) => ({ variant, count, errors })));
      return flaggr.evaluations?.() ?? new Response("{}", { status: 202 });
    }
    return new Response("OK", { status: 200, headers: { "X-Shorted-Build": "ok-1" } });
  }, () => run(async (times) => {
    for (let i = 0; i < times; i++) {
      const resp = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, ctx);
      assert.equal(resp.headers.get("X-Shorted-Origin"), "vke");
    }
    await Promise.all(tasks);
  }, batches));
  return batches;
}

const flaggrDown = () => new Response("down", { status: 503 });

test("a check that falls back because Flaggr could not be read is counted as failed", async () => {
  const batches = await countedByFlaggr({ flags: flaggrDown, evaluate: flaggrDown }, (ask) => ask(2));
  assert.deepEqual(batches, [[{ variant: "true", count: 2, errors: 2 }]]);
});

test("a check that Flaggr answers itself, or whose flag it does not have, is no failed check", async () => {
  // Flaggr counts what it is asked to evaluate, so counting it here would count it twice.
  const answered = () => new Response(JSON.stringify({ value: true }), { status: 200 });
  assert.deepEqual(await countedByFlaggr({ flags: flaggrDown, evaluate: answered }, (ask) => ask(4)), []);
  const noFlags = () => new Response(JSON.stringify({ flags: [] }), { status: 200 });
  assert.deepEqual(await countedByFlaggr({ flags: noFlags, evaluate: flaggrDown }, (ask) => ask(4)), []);
});

test("counts that Flaggr could not take are sent once it is back, with no extra requests meanwhile", async () => {
  const flaggr = { flags: flaggrDown, evaluate: flaggrDown, evaluations: () => { throw new TypeError("fetch failed"); } };
  await countedByFlaggr(flaggr, async (ask, batches) => {
    await ask(3);
    assert.equal(batches.length, 1, "kept counts do not bring the next flush forward");
    flaggr.evaluations = undefined;
    await ask(1);
    assert.deepEqual(batches[1], [{ variant: "true", count: 4, errors: 4 }]);
    await ask(2);
    assert.deepEqual(batches[2], [{ variant: "true", count: 2, errors: 2 }], "and sent only once");
  });
});

test("responses expose X-Flaggr-Flags and X-Shorted-Origin for browser error correlation without clobbering existing exposed headers", async () => {
  const envVke = vkeEnv({
    SHORTS_VKE_PRIMARY_ENABLED: "true",
    SHORTS_VKE_FLAGGR_KEY: "shorts-api-vke-primary",
  });
  const envCloudRun = vkeEnv({
    SHORTS_VKE_PRIMARY_ENABLED: "false",
    SHORTS_VKE_FLAGGR_KEY: "shorts-api-vke-primary",
  });

  await withMockFetch(async () => {
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Expose-Headers": "X-Shorted-Build",
      },
    });
  }, async () => {
    const vkeResp = await worker.fetch(new Request("https://api.shorted.com.au/health"), envVke);
    assert.equal(vkeResp.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(vkeResp.headers.get("X-Flaggr-Flags"), "shorts-api-vke-primary=true");
    assert.equal(
      vkeResp.headers.get("Access-Control-Expose-Headers"),
      "X-Shorted-Build, X-Flaggr-Flags, X-Shorted-Origin, X-Shorted-Cache, Server-Timing",
    );

    const crResp = await worker.fetch(new Request("https://api.shorted.com.au/health"), envCloudRun);
    assert.equal(crResp.headers.get("X-Shorted-Origin"), "cloudrun");
    assert.equal(crResp.headers.get("X-Flaggr-Flags"), "shorts-api-vke-primary=false");
    assert.equal(
      crResp.headers.get("Access-Control-Expose-Headers"),
      "X-Shorted-Build, X-Flaggr-Flags, X-Shorted-Origin, X-Shorted-Cache, Server-Timing",
    );
  });
});

test("HOT cached RPC hits preserve X-Flaggr-Flags, X-Shorted-Origin, and Access-Control-Expose-Headers", async () => {
  const envVke = vkeEnv({
    SHORTS_VKE_PRIMARY_ENABLED: "true",
    SHORTS_VKE_FLAGGR_KEY: "shorts-api-vke-primary",
  });
  let originCalls = 0;
  const body = JSON.stringify({ period: "1m", limit: 99 });
  const prevCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async () => undefined,
      put: async () => {},
    },
  };

  try {
    await withMockFetch(async () => {
      originCalls++;
      return new Response(JSON.stringify({ timeSeries: [] }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Expose-Headers": "X-Shorted-Build",
        },
      });
    }, async () => {
      const req1 = new Request("https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/GetTopShorts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      const missResp = await worker.fetch(req1, envVke);
      assert.equal(missResp.headers.get("X-Shorted-Cache"), "MISS");
      assert.equal(missResp.headers.get("X-Flaggr-Flags"), "shorts-api-vke-primary=true");
      assert.equal(originCalls, 1);

      const req2 = new Request("https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/GetTopShorts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      const hotResp = await worker.fetch(req2, envVke);
      assert.equal(hotResp.headers.get("X-Shorted-Cache"), "HOT");
      assert.equal(hotResp.headers.get("X-Flaggr-Flags"), "shorts-api-vke-primary=true");
      assert.equal(hotResp.headers.get("X-Shorted-Origin"), "vke");
      assert.match(hotResp.headers.get("Server-Timing") ?? "", /edge;desc="HOT"/);
      const exposed = (hotResp.headers.get("Access-Control-Expose-Headers") ?? "")
        .split(",")
        .map((h) => h.trim());
      for (const expected of ["X-Shorted-Build", "X-Flaggr-Flags", "X-Shorted-Origin", "X-Shorted-Cache", "Server-Timing"]) {
        assert.ok(exposed.includes(expected), `missing ${expected} in ${exposed.join(", ")}`);
      }
      assert.equal(originCalls, 1, "HOT hit must not call origin");
    });
  } finally {
    resetHotCacheForTests();
    if (prevCaches === undefined) delete globalThis.caches;
    else globalThis.caches = prevCaches;
  }
});

test("concurrent Flaggr snapshot SWR requests never share cross-request Promises or double-fetch", async () => {
  const env = vkeEnv({
    SHORTS_VKE_PRIMARY_ENABLED: "false",
    FLAGGR_API_KEY: "fgr_sdk_test",
    FLAGGR_SERVICE_ID: "service-1792895635757",
    SHORTS_VKE_FLAGGR_TTL_MS: "10",
  });
  let snapshotCalls = 0;
  let releaseSecondFetch;
  const req2Tasks = [];
  const req3Tasks = [];

  await withMockFetch(async (url) => {
    const s = String(url);
    if (s.includes("/api/sdk/v1/flags")) {
      snapshotCalls += 1;
      if (snapshotCalls === 1) {
        return new Response(JSON.stringify({
          version: "1",
          flags: [{ key: "shorts-api-vke-primary", type: "boolean", enabled: true, defaultValue: true, variants: [], targeting: [], overrides: [] }],
        }), { status: 200 });
      }
      return new Promise((resolve) => {
        releaseSecondFetch = () =>
          resolve(new Response(JSON.stringify({
            version: "2",
            flags: [{ key: "shorts-api-vke-primary", type: "boolean", enabled: true, defaultValue: false, variants: [], targeting: [], overrides: [] }],
          }), { status: 200 }));
      });
    }
    return new Response("OK", { status: 200, headers: { "X-Shorted-Build": "ok-1" } });
  }, async () => {
    // Warm isolate snapshot
    const r1 = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, makeCtx());
    assert.equal(r1.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(snapshotCalls, 1);

    // Wait past 10ms TTL so snapshot enters SWR stale window
    await new Promise((r) => setTimeout(r, 20));

    // Request 2 and Request 3 arrive concurrently while refresh is in flight
    const [r2, r3] = await Promise.all([
      worker.fetch(new Request("https://api.shorted.com.au/health"), env, { waitUntil(p) { req2Tasks.push(p); } }),
      worker.fetch(new Request("https://api.shorted.com.au/health"), env, { waitUntil(p) { req3Tasks.push(p); } }),
    ]);

    assert.equal(r2.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(r3.headers.get("X-Shorted-Origin"), "vke");
    assert.equal(snapshotCalls, 2, "concurrent SWR requests must trigger only one background refresh");
    assert.equal(req2Tasks.length, 1, "first stale request schedules its own background refresh");
    assert.equal(
      req3Tasks.length,
      0,
      "second concurrent request must NOT waitUntil or share Request 2's fetch Promise (prevents Cloudflare cross-request I/O errors)",
    );

    releaseSecondFetch();
    await Promise.all(req2Tasks);

    const r4 = await worker.fetch(new Request("https://api.shorted.com.au/health"), env, makeCtx());
    assert.equal(r4.headers.get("X-Shorted-Origin"), "cloudrun");
  });
});

test("hotCache skips oversized responses and enforces total heap byte budget via LRU eviction", async () => {
  resetHotCacheForTests();
  const prevCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async () => undefined,
      put: async () => {},
    },
  };
  const env = vkeEnv({ SHORTS_VKE_PRIMARY_ENABLED: "false" });
  const oversizedPayload = "x".repeat(HOT_CACHE_MAX_ENTRY_BYTES + 1024);
  const mediumPayload = "y".repeat(200 * 1024); // 200 KiB (fits under 256 KiB cap)

  try {
    await withMockFetch(async (_url, init) => {
      const reqText = new TextDecoder().decode(init.body);
      if (reqText.includes("BIG")) {
        return new Response(oversizedPayload, {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(oversizedPayload.length),
          },
        });
      }
      return new Response(mediumPayload, {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(mediumPayload.length),
        },
      });
    }, async () => {
      // Oversized payload must never enter isolate hotCache
      const bigResp = await worker.fetch(
        new Request("https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/GetStockData", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productCode: "BIG" }),
        }),
        env,
        makeCtx(),
      );
      assert.equal(bigResp.status, 200);
      assert.equal(getHotCacheStats().entries, 0);
      assert.equal(getHotCacheStats().totalBytes, 0);

      // Flood with 50 distinct 200 KiB entries (~10 MiB > 8 MiB budget)
      for (let i = 0; i < 50; i++) {
        const resp = await worker.fetch(
          new Request("https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/GetStockData", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ productCode: `STK${i}` }),
          }),
          env,
          makeCtx(),
        );
        assert.equal(resp.status, 200);
      }

      const stats = getHotCacheStats();
      assert.ok(
        stats.totalBytes <= HOT_CACHE_MAX_TOTAL_BYTES,
        `hotCache totalBytes (${stats.totalBytes}) must never exceed ${HOT_CACHE_MAX_TOTAL_BYTES}`,
      );
      assert.ok(stats.entries > 0 && stats.entries <= Math.floor(HOT_CACHE_MAX_TOTAL_BYTES / (200 * 1024)));
    });
  } finally {
    resetHotCacheForTests();
    if (prevCaches === undefined) delete globalThis.caches;
    else globalThis.caches = prevCaches;
  }
});

test("non-idempotent mutation timeout on VKE is not retried and returns structured 504 instead of throwing", async () => {
  const calls = [];
  const env = vkeEnv({ SHORTS_VKE_MUTATION_TIMEOUT_MS: "25" });

  await withMockFetch(async (url, init) => {
    calls.push(String(url));
    return await new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        reject(init.signal.reason || new DOMException("aborted", "TimeoutError"));
      });
    });
  }, async () => {
    const req = new Request(
      "https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/CreateAlertMonitor",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user-jwt",
        },
        body: JSON.stringify({ stock: "BHP" }),
      },
    );
    const resp = await worker.fetch(req, env, makeCtx());
    assert.equal(resp.status, 504);
    assert.equal(resp.headers.get("X-Shorted-Cache"), "BYPASS");
    const body = await resp.json();
    assert.equal(body.code, "deadline_exceeded");
    assert.equal(calls.length, 1, "mutation timeout must never trigger a second submission");
  });
});

test("frontend POST does not retry on upstream transport error and returns 502 instead of throwing", async () => {
  const calls = [];
  await withMockFetch(async (url) => {
    calls.push(String(url));
    throw new TypeError("fetch failed");
  }, async () => {
    const req = new Request("https://shorted.com.au/api/waitlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "reader@example.com" }),
    });
    const resp = await worker.fetch(req, vkeEnv(), makeCtx());
    assert.equal(resp.status, 502);
    assert.equal(resp.headers.get("X-Shorted-Cache"), "BYPASS");
    assert.equal(calls.length, 1, "frontend POST must not double-submit on transport error");
  });
});

test("client-aborted POST body read on a cacheable RPC returns 499 instead of crashing the worker", async () => {
  const failingStream = new ReadableStream({
    start(controller) {
      controller.error(new TypeError("Network connection lost"));
    },
  });
  const req = new Request(
    "https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/GetTopShorts",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: failingStream,
      duplex: "half",
    },
  );
  const resp = await worker.fetch(req, vkeEnv({ SHORTS_VKE_PRIMARY_ENABLED: "false" }), makeCtx());
  assert.equal(resp.status, 499);
  assert.equal(resp.headers.get("X-Shorted-Cache"), "BYPASS");
});
