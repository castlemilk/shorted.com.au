import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker, { isCacheablePublicGet, publicReadGetPaths } from "./worker.js";

function createMemoryCache() {
  const store = new Map();
  return {
    async match(req) {
      const hit = store.get(req.url);
      return hit ? hit.clone() : undefined;
    },
    async put(req, resp) {
      store.set(req.url, resp.clone());
    },
    size() {
      return store.size;
    },
  };
}

describe("public REST GET edge caching", () => {
  let originalFetch;
  let originalCaches;
  let memCache;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    originalCaches = globalThis.caches;
    memCache = createMemoryCache();
    globalThis.caches = { default: memCache };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.caches = originalCaches;
  });

  it("exposes exact allowlisted public REST GET paths", () => {
    assert.deepEqual(publicReadGetPaths(), [
      "/api/v1/capital-raisings",
      "/api/v1/cash-runway",
      "/api/v1/commonwealth-grants",
      "/api/v1/gross-short-sales",
      "/api/v1/politician-appointments",
      "/api/v1/politician-gifts",
      "/api/v1/squeeze-radar",
    ]);
  });

  it("caches cold MISS and serves warm HIT with normalized query keys", async () => {
    let originCalls = 0;
    globalThis.fetch = async () => {
      originCalls += 1;
      return new Response(JSON.stringify({ count: 1, items: [{ stockCode: "BHP" }] }), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "Access-Control-Allow-Origin": "*",
        },
      });
    };

    const env = { SHORTS_API_ORIGIN: "https://origin.example" };
    const pending = [];
    const ctx = { waitUntil: (p) => pending.push(p) };

    const r1 = await worker.fetch(
      new Request("https://api.shorted.com.au/api/v1/gross-short-sales?limit=10&stock=BHP"),
      env,
      ctx
    );
    await Promise.all(pending);

    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get("X-Shorted-Cache"), "MISS");
    assert.equal(r1.headers.get("Access-Control-Allow-Origin"), "*");
    assert.match(r1.headers.get("Cache-Control") || "", /s-maxage=300, stale-while-revalidate=300/);
    assert.equal(originCalls, 1);

    // Same query params in reverse order must hit the same normalized cache entry.
    const r2 = await worker.fetch(
      new Request("https://api.shorted.com.au/api/v1/gross-short-sales?stock=BHP&limit=10"),
      env,
      ctx
    );
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get("X-Shorted-Cache"), "HIT");
    assert.equal(originCalls, 1);
    const body = await r2.json();
    assert.equal(body.items[0].stockCode, "BHP");
  });

  it("bypasses cache when caller carries identity headers or uses non-GET", async () => {
    let originCalls = 0;
    globalThis.fetch = async () => {
      originCalls += 1;
      return new Response(JSON.stringify({ count: 0, items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const env = { SHORTS_API_ORIGIN: "https://origin.example" };
    const ctx = { waitUntil: () => {} };

    const authReq = new Request("https://api.shorted.com.au/api/v1/cash-runway?limit=5", {
      headers: { Authorization: "Bearer secret-token" },
    });
    assert.equal(isCacheablePublicGet(authReq, "/api/v1/cash-runway"), false);
    const rAuth = await worker.fetch(authReq, env, ctx);
    assert.equal(rAuth.headers.get("X-Shorted-Cache"), "BYPASS");

    const cookieReq = new Request("https://api.shorted.com.au/api/v1/cash-runway?limit=5", {
      headers: { Cookie: "session=abc" },
    });
    assert.equal(isCacheablePublicGet(cookieReq, "/api/v1/cash-runway"), false);

    const postReq = new Request("https://api.shorted.com.au/api/v1/cash-runway", {
      method: "POST",
    });
    assert.equal(isCacheablePublicGet(postReq, "/api/v1/cash-runway"), false);

    const unallowedReq = new Request("https://api.shorted.com.au/api/v1/internal/portfolio-digest");
    assert.equal(isCacheablePublicGet(unallowedReq, "/api/v1/internal/portfolio-digest"), false);

    assert.equal(memCache.size(), 0);
    assert.equal(originCalls, 1);
  });

  it("does not cache error or no-store origin responses", async () => {
    globalThis.fetch = async () =>
      new Response("upstream error", {
        status: 503,
        headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
      });

    const env = { SHORTS_API_ORIGIN: "https://origin.example" };
    const ctx = { waitUntil: () => {} };
    const r = await worker.fetch(
      new Request("https://api.shorted.com.au/api/v1/cash-runway"),
      env,
      ctx
    );
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("X-Shorted-Cache"), "BYPASS");
    assert.equal(memCache.size(), 0);
  });
});
