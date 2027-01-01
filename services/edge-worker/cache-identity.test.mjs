import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import worker, {
  buildKvCacheKey,
  isCacheableRpc,
  isKvCacheableEndpoint,
  isPublicReadEndpoint,
  publicReadPaths,
  resolvePublicEdgeReadRoute,
  resolveShortsTtl,
} from "./worker.js";
import {
  PREWARM_ENDPOINTS,
  PROTO_PREWARM_ENDPOINTS,
  buildKvKey,
  buildProtoKvKey,
  encodeProtoPayload,
} from "./prewarm.js";

const API = "https://api.shorted.com.au";
const ORIGIN = "https://shorts-origin.test";
const SHORTS = "/shorts.v1alpha1.ShortedStocksService";
const KV_PREFIX = "prewarm:";

// A 32-bit, non-cryptographic reference hash. It is used only to choose two
// request bodies that share a value, so the test can prove a shared value
// does not share an entry.
function shortHash(text) {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash) ^ text.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Runs `fn` with a fake origin, a fake Cache API and a fake KV namespace, and
 * records every origin call, cache write and KV access. `originReply` builds the
 * origin response from the call's record and its ordinal.
 */
async function withEdge(originReply, fn) {
  const saved = { fetch: globalThis.fetch, caches: globalThis.caches };
  const state = {
    originCalls: [],
    cacheStore: new Map(),
    cacheReads: [],
    cacheWrites: [],
    kvStore: new Map(),
    kvMetadata: new Map(),
    kvReads: [],
    kvWrites: [],
    pending: [],
  };

  globalThis.caches = {
    default: {
      // A string key is the Worker's copy of the flags, not an answer to a caller.
      async match(request) {
        if (typeof request === "string") return undefined;
        state.cacheReads.push(request.url);
        const hit = state.cacheStore.get(request.url);
        return hit ? hit.clone() : undefined;
      },
      async put(request, response) {
        if (typeof request === "string") return;
        state.cacheWrites.push(request.url);
        state.cacheStore.set(request.url, response.clone());
      },
    },
  };
  globalThis.fetch = async (url, init) => {
    // The features with a switch are on (switches.test.mjs has the rest).
    if (String(url).startsWith("https://flaggr.dev/")) {
      const on = { enabled: true, defaultValue: true };
      return Response.json({ flags: [{ key: "politician-interests", ...on }, { key: "stock-verdict", ...on }] });
    }
    const call = {
      url: String(url),
      method: init?.method,
      body: init?.body ? new TextDecoder().decode(init.body) : "",
    };
    state.originCalls.push(call);
    return originReply(call, state.originCalls.length, new Headers(init?.headers));
  };

  const env = {
    SHORTS_API_ORIGIN: ORIGIN,
    MARKET_DATA_ORIGIN: "https://market-origin.test",
    EDGE_ANALYTICS_SAMPLE_RATE: "0",
    FLAGGR_API_KEY: "k",
    FLAGGR_SERVICE_ID: "s",
    EDGE_KV: {
      async get(key) {
        state.kvReads.push(key);
        return state.kvStore.get(key) ?? null;
      },
      async getWithMetadata(key) {
        return { value: await this.get(key), metadata: state.kvMetadata.get(key) ?? null };
      },
      async put(key, value, options) {
        state.kvMetadata.set(key, options?.metadata);
        state.kvWrites.push(key);
        state.kvStore.set(key, value);
      },
    },
  };
  const ctx = {
    waitUntil(promise) {
      state.pending.push(Promise.resolve(promise));
    },
  };

  try {
    // Background cache and KV writes are flushed before each response is
    // inspected, so assertions see what a real request would have stored.
    const send = async (request, isolate = worker) => {
      const response = await isolate.fetch(request, env, ctx);
      await Promise.all(state.pending);
      return response;
    };
    return await fn({ env, ctx, state, send });
  } finally {
    await Promise.all(state.pending);
    globalThis.fetch = saved.fetch;
    if (saved.caches === undefined) delete globalThis.caches;
    else globalThis.caches = saved.caches;
  }
}

function jsonOrigin(call, ordinal) {
  return new Response(JSON.stringify({ call: ordinal, echoed: call.body }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function rpc(path, body, headers = {}) {
  return new Request(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

const probeBody = JSON.stringify({ item: "probe" });

function isPrewarmKey(key) {
  return typeof key === "string" && key.startsWith(KV_PREFIX);
}

test("anonymous website charts reuse the API's public cache without a Vercel request", async () => {
  const website = "https://shorted.com.au";
  const path = "/edge/v1/stock/SHR9/data?period=1m";
  await withEdge(jsonOrigin, async ({ send, state }) => {
    const direct = await send(new Request(API + path));
    assert.equal(direct.status, 200);
    const directBody = await direct.text();
    const chart = await send(new Request(website + path));
    assert.equal(await chart.text(), directBody);
    assert.ok(["HOT", "HIT", "KV"].includes(chart.headers.get("X-Shorted-Cache")));
    const withCfCookie = await send(new Request(website + path, {
      headers: { cookie: "__cf_bm=abc123; cf_clearance=xyz789" },
    }));
    assert.equal(await withCfCookie.text(), directBody);
    assert.ok(["HOT", "HIT", "KV"].includes(withCfCookie.headers.get("X-Shorted-Cache")));
    assert.equal(state.originCalls.length, 1);
    assert.ok(state.originCalls[0].url.startsWith(ORIGIN + "/"));
    for (const original of [
      new Request(website + path, { headers: { cookie: "session=fixture" } }),
      new Request(website + path, { headers: { authorization: "Bearer fixture" } }),
      new Request(website + path, { headers: { range: "bytes=0-9" } }),
      new Request(website + path, { method: "HEAD" }),
      new Request(website + path + "&asOf=2025-03-01"),
      new Request(website + "/edge/v1/stock/SHR9/news"),
    ]) {
      await send(original);
      assert.equal(state.originCalls.at(-1).url, original.url);
    }
  });
});

/** Whether a browser draws a kept answer of this age (RFC 9111 max-age, RFC 5861 stale-while-revalidate). */
function browserDraws(response, ageSeconds) {
  const seconds = (name) =>
    Number(new RegExp(`(?:^|[\\s,])${name}=(\\d+)`).exec(response.headers.get("cache-control") ?? "")?.[1] ?? 0);
  return ageSeconds < seconds("max-age") + seconds("stale-while-revalidate");
}

test("a browser asks again for a chart it kept before the day's load, at every period", async () => {
  // Reported on 30 Dec 2026: WBT's 1y chart ended on 18 Dec, its 3m chart on 21 Dec. The purge
  // after a load cannot reach a browser, and it keeps each period by its own address.
  await withEdge(jsonOrigin, async ({ send }) => {
    for (const period of ["1m", "3m", "6m", "1y", "2y", "max"]) {
      const address = `https://shorted.com.au/edge/v1/stock/WBT/data?period=${period}`;
      // The second read comes from the worker's own copy, which has a header of its own.
      for (const response of [await send(new Request(address)), await send(new Request(address))]) {
        assert.equal(response.status, 200);
        assert.equal(browserDraws(response, 60), true, `${period}: asked for on every press`);
        assert.equal(browserDraws(response, 6 * 60), false, `${period}: kept for over five minutes`);
      }
    }
  });
});

test("website chart reads enforce browser and API limits before reading the cache", async () => {
  await withEdge(jsonOrigin, async ({ send, state, env }) => {
    const checks = [];
    env.EDGE_RATE_LIMIT_ENABLED = "true";
    env.BROWSER_ANON_BURST_RATE_LIMITER = { limit() { checks.push("browser"); return { success: true }; } };
    env.ANON_BURST_RATE_LIMITER = { limit() { checks.push("api"); return { success: false }; } };
    const response = await send(new Request("https://shorted.com.au/edge/v1/stock/BHP/data?period=1m"));
    assert.equal(response.status, 429);
    assert.deepEqual(checks, ["browser", "api"]);
    assert.equal(state.originCalls.length, 0);
    assert.equal(state.kvReads.length, 0);
  });
});

test("non-allowlisted paths pass through every tier, whatever headers they carry", async () => {
  const path = "/shorts.v1alpha1.ExampleService/UpdateExample";
  const body = JSON.stringify({ item: "same-body" });
  const credentialed = [
    {},
    { Authorization: "Bearer example-token" },
    { "x-user-id": "user-1" },
    { "x-internal-secret": "example-secret" },
  ];

  await withEdge(jsonOrigin, async ({ send, state }) => {
    for (const [index, headers] of credentialed.entries()) {
      const response = await send(rpc(path, body, headers));
      assert.equal(response.headers.get("X-Shorted-Cache"), "BYPASS");
      assert.deepEqual(await response.json(), {
        call: index + 1,
        echoed: body,
      });
    }

    assert.equal(state.originCalls.length, credentialed.length);
    assert.deepEqual(state.cacheWrites, []);
    assert.deepEqual(state.kvWrites, []);
    assert.deepEqual(state.kvReads.filter(isPrewarmKey), []);
  });
});

test("a repeated identical mutation reaches the origin every time", async () => {
  const path = "/shorts.v1alpha1.ExampleService/CreateExample";
  const body = JSON.stringify({ name: "example" });

  await withEdge(jsonOrigin, async ({ send, state }) => {
    for (let i = 1; i <= 3; i++) {
      const response = await send(rpc(path, body));
      assert.equal((await response.json()).call, i);
    }
    assert.equal(state.originCalls.length, 3);
    assert.deepEqual(state.cacheWrites, []);
    assert.deepEqual(state.kvWrites, []);
  });
});

test("a cold public RPC reads and hashes its POST body once for all cache tiers", async (t) => {
  const path = `${SHORTS}/GetStock`;
  const body = '{ "product_code": "ONE" }';
  const request = rpc(path, body);
  const clone = t.mock.method(request, "clone");
  const digest = t.mock.method(crypto.subtle, "digest");
  await withEdge(jsonOrigin, async ({ send, state }) => {
    const response = await send(request);
    assert.equal(response.headers.get("X-Shorted-Cache"), "MISS");
    assert.deepEqual(await response.json(), { call: 1, echoed: body });
    assert.equal(state.cacheWrites.length, 1);
    assert.equal(state.kvWrites.length, 1);
    assert.equal(digest.mock.callCount(), 1, "one SHA-256 across hot, Cache API and KV keys");
    assert.ok(clone.mock.callCount() <= 1, "read at most one request clone");
  });
});

test("paid Connect GetStock reads reach the origin before and after an anonymous cache fill", async () => {
  const path = `${SHORTS}/GetStock`;
  const body = JSON.stringify({ productCode: "BHP" });
  const connect = { "connect-protocol-version": "1" };
  const paid = { ...connect, authorization: "Bearer fixture" };
  const origin = (call, ordinal, headers) => {
    const member = headers.get("authorization") === paid.authorization;
    assert.equal(call.body, body);
    assert.equal(headers.get("connect-protocol-version"), "1");
    return Response.json({ member, ordinal }, {
      headers: { "x-ratelimit-monthly-limit": member ? "10000" : "500" },
    });
  };

  await withEdge(origin, async ({ send, state }) => {
    async function readPaid(ordinal) {
      const result = await send(rpc(path, body, paid));
      assert.equal(result.headers.get("X-Shorted-Cache"), "BYPASS");
      assert.equal(result.headers.get("x-ratelimit-monthly-limit"), "10000");
      assert.deepEqual(await result.json(), { member: true, ordinal });
    }
    await readPaid(1);
    assert.equal(state.cacheReads.length, 0);
    assert.equal(state.kvReads.length, 0);
    assert.equal(state.cacheWrites.length, 0);
    assert.equal(state.kvWrites.length, 0);

    const cold = await send(rpc(path, body, connect));
    assert.equal(cold.headers.get("X-Shorted-Cache"), "MISS");
    assert.equal(cold.headers.get("x-ratelimit-monthly-limit"), "500");
    assert.deepEqual(await cold.json(), { member: false, ordinal: 2 });

    const reads = state.kvReads.length;
    await readPaid(3);
    const warm = await send(rpc(path, body, connect));
    assert.equal(warm.headers.get("X-Shorted-Cache"), "HOT");
    assert.deepEqual(await warm.json(), { member: false, ordinal: 2 });
    assert.equal(state.originCalls.length, 3);
    assert.equal(state.cacheReads.length, 1);
    assert.equal(state.cacheWrites.length, 1);
    assert.equal(state.kvReads.length, reads);
    assert.equal(state.kvWrites.length, 1);
  });
});

test("caller identity keeps public reads out of the shared cache", () => {
  for (const path of [`${SHORTS}/GetStock`, "/marketdata.v1.MarketDataService/GetStockPrice"]) {
    for (const headers of [
      { authorization: "fixture" },
      { "X-API-Key": "example" },
      { Cookie: "session=fixture" },
      { "Proxy-Authorization": "fixture" },
      { "x-user-id": "u1" },
      { "x-internal-secret": "example-secret" },
      { Authorization: "" },
    ]) {
      assert.equal(isCacheableRpc(rpc(path, "{}", headers), path), false, Object.keys(headers)[0]);
    }
  }
});

test("housing caches populated website renders per region and sends other callers to origin", async () => {
  const path = "/shorts.v1alpha1.HousingService/GetHousingOverview";
  const headers = { "user-agent": "shorted-web-ssr", "x-shorted-ssr-bypass": "website-fixture", "connect-protocol-version": "1" };
  const stateBody = JSON.stringify({ regionType: "state" });
  let empty = true;
  await withEdge((call) => {
    const metrics = empty ? [] : [{ regionType: JSON.parse(call.body).regionType }];
    return Response.json({ metrics }, { headers: { vary: "Origin, Accept-Encoding" } });
  }, async ({ env, send, state }) => {
    env.RATE_LIMIT_SSR_BYPASS_SECRET = "website-fixture";
    const read = (body, identity) => send(rpc(path, body, identity));
    assert.equal((await read(stateBody, headers)).headers.get("X-Shorted-Cache"), "BYPASS");
    empty = false;
    const first = await read(stateBody, headers);
    assert.equal(first.headers.get("X-Shorted-Cache"), "MISS");
    const repeat = await read(stateBody, headers);
    assert.equal(repeat.headers.get("X-Shorted-Cache"), "HOT");
    assert.deepEqual(await repeat.json(), await first.json());
    const city = await read(JSON.stringify({ regionType: "gccsa" }), headers);
    assert.equal(city.headers.get("X-Shorted-Cache"), "MISS");
    assert.deepEqual(await city.json(), { metrics: [{ regionType: "gccsa" }] });
    assert.equal(state.originCalls.length, 3);
    for (const caller of [{}, { ...headers, "x-shorted-ssr-bypass": "expired" }, { ...headers, authorization: "Bearer member" }, { ...headers, cookie: "session=member" }, { ...headers, origin: "https://shorted.com.au" }]) {
      assert.equal((await read(stateBody, caller)).headers.get("X-Shorted-Cache"), "BYPASS");
    }
    assert.equal(state.originCalls.length, 8);
    assert.equal(state.cacheWrites.length, 2);
  });
});

test("a cold PoP reuses a verified housing fill until its original deadline", async () => {
  const path = "/shorts.v1alpha1.HousingService/GetHousingOverview";
  const headers = { "user-agent": "shorted-web-ssr", "x-shorted-ssr-bypass": "website-fixture" };
  const body = JSON.stringify({ regionType: "cold-pop" });
  const data = { metrics: [{ count: 31 }] };
  await withEdge(() => Response.json(data), async ({ state, env, send }) => {
    env.RATE_LIMIT_SSR_BYPASS_SECRET = "website-fixture";
    const fetchAt = async label => {
      state.cacheStore.clear();
      const { default: isolate } = await import("./worker.js?location=" + label);
      return send(rpc(path, body, headers), isolate);
    };
    assert.equal((await fetchAt("first")).headers.get("X-Shorted-Cache"), "MISS");
    assert.equal(state.kvWrites.length, 1);
    const key = state.kvWrites[0];
    assert.ok(state.kvMetadata.get(key).expiresAt > Date.now());
    state.kvMetadata.set(key, { expiresAt: Date.now() + 30_000 });
    for (let i = 0; i < 5; i++) {
      const response = await fetchAt("warm" + i);
      assert.equal(response.headers.get("X-Shorted-Cache"), "KV");
      assert.deepEqual(await response.json(), data);
      const local = [...state.cacheStore.values()][0];
      const seconds = Number(local.headers.get("Cache-Control").match(/^s-maxage=(\d+)$/)[1]);
      assert.ok(seconds > 0 && seconds <= 30);
    }
    assert.equal(state.originCalls.length, 1);
    state.kvMetadata.set(key, { expiresAt: Date.now() - 1 });
    assert.equal((await fetchAt("expired")).headers.get("X-Shorted-Cache"), "MISS");
    state.kvMetadata.delete(key);
    assert.equal((await fetchAt("missing-metadata")).headers.get("X-Shorted-Cache"), "MISS");
    assert.equal(state.originCalls.length, 3);
  });
});

test("housing leaves failed, private and malformed origin responses out of both caches", async () => {
  const path = "/shorts.v1alpha1.HousingService/GetHousingOverview";
  const headers = { "user-agent": "shorted-web-ssr", "x-shorted-ssr-bypass": "website-fixture" };
  const populated = JSON.stringify({ metrics: [{ regionType: "national" }] });
  for (const [body, status, policy] of [
    [null, 204, {}],
    [populated, 200, { "cache-control": "private, no-store" }],
    [populated, 200, { "set-cookie": "example=1" }],
    [populated, 200, { vary: "Authorization" }],
    ["invalid", 200, {}],
    ["unavailable", 503, {}],
  ]) {
    await withEdge(() => new Response(body, { status, headers: { "content-type": "application/json", ...policy } }), async ({ env, send, state }) => {
      env.RATE_LIMIT_SSR_BYPASS_SECRET = "website-fixture";
      for (let i = 0; i < 2; i++) {
        const response = await send(rpc(path, "{}", headers));
        assert.equal(response.status, status);
        assert.equal(response.headers.get("X-Shorted-Cache"), "BYPASS");
      }
      assert.equal(state.originCalls.length, 2);
      assert.equal(state.cacheWrites.length, 0);
      assert.equal(state.kvWrites.length, 0);
    });
  }
});

test("anonymous ownership reads share an entry and keep feed pages apart", async () => {
  // OwnershipService's fourteen reads (and their ShortedStocksService mirrors) are
  // read-only and caller-invariant: each assembles its answer from the one universe
  // the API caches, and none reads a caller. A feed page's cursor is in the body.
  const path = "/shorts.v1alpha1.OwnershipService/ListSubstantialNotices";
  const first = JSON.stringify({ window: 30, limit: 50 });
  const second = JSON.stringify({ window: 30, limit: 50, cursor: "2026-10-01|https://x/1.pdf" });

  await withEdge(jsonOrigin, async ({ send, state }) => {
    const member = await send(rpc(path, first, { Authorization: "Bearer caller-a" }));
    assert.equal(member.headers.get("X-Shorted-Cache"), "BYPASS");
    const a = await send(rpc(path, first));
    assert.equal(a.headers.get("X-Shorted-Cache"), "MISS");
    const b = await send(rpc(path, first));
    assert.equal(b.headers.get("X-Shorted-Cache"), "HOT");
    assert.equal(await b.text(), await a.text());
    const c = await send(rpc(path, second));
    assert.equal(c.headers.get("X-Shorted-Cache"), "MISS");
    assert.equal(state.originCalls.length, 3);
  });
  for (const service of ["OwnershipService", "ShortedStocksService"]) {
    assert.equal(isPublicReadEndpoint(`/shorts.v1alpha1.${service}/GetStockOwnership`), true);
    assert.equal(isPublicReadEndpoint(`/shorts.v1alpha1.${service}/GetStockOwnershipHistory`), false);
  }
});

test("a KV-cacheable read is stored under a SHA-256 body key", async () => {
  const path = `${SHORTS}/GetStockData`;
  const body = JSON.stringify({ product_code: "KVX1", period: "3m" });

  await withEdge(jsonOrigin, async ({ send, state }) => {
    const response = await send(rpc(path, body));
    assert.equal(response.headers.get("X-Shorted-Cache"), "MISS");

    const expected = `${KV_PREFIX}v1:shorts.v1alpha1.ShortedStocksService_GetStockData:${await sha256Hex(body)}`;
    assert.ok(state.kvWrites.includes(expected), `expected KV write ${expected}`);
  });
});

test("two bodies that share a 32-bit hash keep separate hot and KV entries", async () => {
  const path = `${SHORTS}/GetStock`;
  const first = JSON.stringify({ product_code: "00000r" });
  const second = JSON.stringify({ product_code: "000020" });
  assert.notEqual(first, second);
  assert.equal(shortHash(first), shortHash(second));

  await withEdge(jsonOrigin, async ({ send, state }) => {
    const one = await send(rpc(path, first));
    assert.equal(one.headers.get("X-Shorted-Cache"), "MISS");
    assert.equal((await one.json()).echoed, first);

    const two = await send(rpc(path, second));
    assert.equal(two.headers.get("X-Shorted-Cache"), "MISS");
    assert.equal((await two.json()).echoed, second);

    assert.equal(state.originCalls.length, 2);
    assert.equal(new Set(state.kvWrites).size, 2);
  });
});

test("allowlisting is anchored to the full service and method", () => {
  const nearMisses = [
    `${SHORTS}/GetStockPricesHistory`,
    `${SHORTS}/GetStockAlerts`,
    `${SHORTS}/GetStock/extra`,
    `/prefix${SHORTS}/GetStock`,
    `/shorts.v1alpha1.ExampleService/GetStock`,
    `${SHORTS}/GetStockNewsDigest`,
    `/marketdata.v1.MarketDataService/GetExampleOnly`,
    `${SHORTS}/GetViewerExample`,
  ];
  for (const path of nearMisses) {
    assert.equal(isPublicReadEndpoint(path), false, path);
    assert.equal(isCacheableRpc(rpc(path, probeBody), path), false, path);
  }

  const allowed = [
    `${SHORTS}/GetStock`,
    "/shorts.v1alpha1.StockService/GetStock",
    "/marketdata.v1.MarketDataService/GetStockCorrelations",
  ];
  for (const path of allowed) {
    assert.equal(isPublicReadEndpoint(path), true, path);
  }
});

test("only POST reaches a cache tier, and only for an allowlisted read", () => {
  const path = `${SHORTS}/GetStock`;
  assert.equal(isCacheableRpc(rpc(path, probeBody), path), true);
  assert.equal(isCacheableRpc(new Request(`${API}${path}`, { method: "GET" }), path), false);
  assert.equal(isCacheableRpc(rpc("/shorts.v1alpha1.ExampleService/Anything", probeBody), "/shorts.v1alpha1.ExampleService/Anything"), false);
});

test("only a JSON body reaches a cache tier", () => {
  const path = `${SHORTS}/GetStock`;
  const withType = (type) => new Request(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": type },
    body: probeBody,
  });
  assert.equal(isCacheableRpc(withType("application/json"), path), true);
  assert.equal(isCacheableRpc(withType("application/json; charset=utf-8"), path), true);
  assert.equal(isCacheableRpc(withType("Application/JSON"), path), true);
  assert.equal(isCacheableRpc(withType("application/proto"), path), false);
  assert.equal(isCacheableRpc(withType("application/connect+json"), path), false);
  assert.equal(isCacheableRpc(withType("text/plain;charset=UTF-8"), path), false);
});

test("a non-JSON request to an allowlisted read passes through every tier uncached", async () => {
  const path = `${SHORTS}/GetTopShorts`;
  // Two distinct binary request bodies.
  const bodies = [new Uint8Array([0x10, 0xc8, 0x01]), new Uint8Array([0x10, 0xc9, 0x01])];

  await withEdge(jsonOrigin, async ({ send, state }) => {
    for (const [index, bytes] of bodies.entries()) {
      const response = await send(new Request(`${API}${path}`, {
        method: "POST",
        headers: { "content-type": "application/proto" },
        body: bytes,
      }));
      assert.equal(response.headers.get("X-Shorted-Cache"), "BYPASS");
      assert.equal((await response.json()).call, index + 1);
    }
    assert.equal(state.originCalls.length, bodies.length);
    assert.deepEqual(state.cacheWrites, []);
    assert.deepEqual(state.kvWrites, []);
  });
});

test("every KV-cached path is allowlisted", async () => {
  const services = [
    "shorts.v1alpha1.ShortedStocksService",
    "shorts.v1alpha1.StockService",
    "shorts.v1alpha1.NewsService",
    "shorts.v1alpha1.MarketService",
    "shorts.v1alpha1.ReportsService",
    "shorts.v1alpha1.IndustryIntelligenceService",
    "shorts.v1alpha1.ExampleService",
    "marketdata.v1.MarketDataService",
  ];
  const methods = [
    "GetTopShorts", "GetIndustryTreeMap", "GetIndustryIntelligence",
    "GetWeeklyReport", "GetAvailableDates", "GetMarketByDate", "GetStock", "GetStockDetails",
    "GetStockData", "GetStockPrices", "GetStockNews", "GetStockFinancialHighlights", "GetNews",
    "GetAnnouncement", "GetMarketNews", "GetStockPrice", "GetMultipleStockPrices",
    "GetHistoricalPrices", "GetDirectorTrades", "GetExampleOnly",
  ];

  let kvCacheable = 0;
  for (const service of services) {
    for (const method of methods) {
      const path = `/${service}/${method}`;
      if (isKvCacheableEndpoint(path)) {
        kvCacheable++;
        assert.equal(isPublicReadEndpoint(path), true, path);
      }
      const key = await buildKvCacheKey(rpc(path, probeBody), path, "v1");
      if (key !== null) assert.equal(isPublicReadEndpoint(path), true, path);
    }
  }
  assert.ok(kvCacheable > 0);
});

test("every prewarmed endpoint is allowlisted and writes the key the worker reads", async () => {
  for (const endpoint of PREWARM_ENDPOINTS) {
    assert.equal(isPublicReadEndpoint(endpoint.path), true, endpoint.path);
    assert.equal(isKvCacheableEndpoint(endpoint.path), true, endpoint.path);

    const written = await buildKvKey(endpoint, "v1");
    const read = await buildKvCacheKey(
      rpc(endpoint.path, JSON.stringify(endpoint.body)),
      endpoint.path,
      "v1",
    );
    assert.equal(written, read, endpoint.path);
  }
});

test("every public edge read resolves to an allowlisted path", () => {
  const reads = [
    "/edge/v1/top-shorts?period=3m&limit=10",
    "/edge/v1/industry-treemap?period=3m",
    "/edge/v1/available-dates",
    "/edge/v1/market-by-date?date=2026-10-01",
    "/edge/v1/weekly-report?period=1w",
    "/edge/v1/news?limit=5",
    "/edge/v1/announcements?limit=5",
    "/edge/v1/news/market?limit=5",
    "/edge/v1/stock/BHP",
    "/edge/v1/stock/BHP/details",
    "/edge/v1/stock/BHP/data?period=3m",
    "/edge/v1/stock/BHP/news?limit=5",
    "/edge/v1/market/stock/BHP/price",
    "/edge/v1/market/stock/BHP/history?period=3m",
    "/edge/v1/market/stocks/prices?codes=BHP,CBA",
  ];
  for (const read of reads) {
    const route = resolvePublicEdgeReadRoute(new URL(`${API}${read}`));
    assert.ok(route, read);
    const request = rpc(route.path, JSON.stringify(route.body));
    assert.equal(isCacheableRpc(request, route.path), true, route.path);
  }
});

// The reviewed allowlist. Changing PUBLIC_READ_RPCS in worker.js means
// changing this list in the same commit, where a reviewer sees both.
const REVIEWED_PUBLIC_READS = [
  "/marketdata.v1.MarketDataService/GetHistoricalPrices",
  "/marketdata.v1.MarketDataService/GetMultipleStockPrices",
  "/marketdata.v1.MarketDataService/GetStockCorrelations",
  "/marketdata.v1.MarketDataService/GetStockPrice",
  "/shorts.v1alpha1.EconomyService/GetEconomicSeries",
  "/shorts.v1alpha1.EconomyService/ListEconomicSeries",
  "/shorts.v1alpha1.EconomyService/ListStateCompanies",
  "/shorts.v1alpha1.HousingService/GetCouncilProfile",
  "/shorts.v1alpha1.HousingService/GetHousingOverview",
  "/shorts.v1alpha1.HousingService/GetSuburbMetricColumns",
  "/shorts.v1alpha1.HousingService/GetSuburbProfile",
  "/shorts.v1alpha1.HousingService/ListCouncils",
  "/shorts.v1alpha1.HousingService/ListStateSuburbs",
  "/shorts.v1alpha1.IndustryIntelligenceService/GetIndustryIntelligence",
  "/shorts.v1alpha1.MarketService/GetAvailableDates",
  "/shorts.v1alpha1.MarketService/GetBattlegroundStocks",
  "/shorts.v1alpha1.MarketService/GetIndustryTreeMap",
  "/shorts.v1alpha1.MarketService/GetMarketByDate",
  "/shorts.v1alpha1.MarketService/GetTopShorts",
  "/shorts.v1alpha1.MarketService/ListMarketMoves",
  "/shorts.v1alpha1.NewsService/GetEditorialTake",
  "/shorts.v1alpha1.NewsService/GetMarketNews",
  "/shorts.v1alpha1.NewsService/GetStockNews",
  "/shorts.v1alpha1.NewsService/ListEditorialTakes",
  "/shorts.v1alpha1.OwnershipService/CompareFundSnapshots",
  "/shorts.v1alpha1.OwnershipService/GetFundPortfolio",
  "/shorts.v1alpha1.OwnershipService/GetInstitution",
  "/shorts.v1alpha1.OwnershipService/GetOwnershipActivity",
  "/shorts.v1alpha1.OwnershipService/GetOwnershipFlows",
  "/shorts.v1alpha1.OwnershipService/GetOwnershipMap",
  "/shorts.v1alpha1.OwnershipService/GetOwnershipOverview",
  "/shorts.v1alpha1.OwnershipService/GetStockFundSeries",
  "/shorts.v1alpha1.OwnershipService/GetStockOwnership",
  "/shorts.v1alpha1.OwnershipService/ListFundPositionChanges",
  "/shorts.v1alpha1.OwnershipService/ListFunds",
  "/shorts.v1alpha1.OwnershipService/ListInstitutions",
  "/shorts.v1alpha1.OwnershipService/ListStockRegisters",
  "/shorts.v1alpha1.OwnershipService/ListSubstantialNotices",
  "/shorts.v1alpha1.PoliticiansService/GetDonationsOverview",
  "/shorts.v1alpha1.PoliticiansService/GetParliamentOverview",
  "/shorts.v1alpha1.PoliticiansService/GetPolitician",
  "/shorts.v1alpha1.PoliticiansService/GetPoliticianAnalytics",
  "/shorts.v1alpha1.PoliticiansService/GetPoliticianExplorerProfile",
  "/shorts.v1alpha1.PoliticiansService/GetRegisterActivity",
  "/shorts.v1alpha1.PoliticiansService/GetRegisterExplorer",
  "/shorts.v1alpha1.PoliticiansService/ListDistinctiveHoldings",
  "/shorts.v1alpha1.PoliticiansService/ListPartyFunding",
  "/shorts.v1alpha1.PoliticiansService/ListPoliticianStocks",
  "/shorts.v1alpha1.PoliticiansService/ListPoliticianSummaries",
  "/shorts.v1alpha1.PoliticiansService/ListPoliticians",
  "/shorts.v1alpha1.PoliticiansService/ListRegisterChanges",
  "/shorts.v1alpha1.PoliticiansService/ListShortInterestOverlap",
  "/shorts.v1alpha1.PoliticiansService/ListStockPoliticians",
  "/shorts.v1alpha1.PoliticiansService/ListTopDonors",
  "/shorts.v1alpha1.ReportsService/GetWeeklyReport",
  "/shorts.v1alpha1.ScreenerService/ScreenStocks",
  "/shorts.v1alpha1.SearchService/SearchStocks",
  "/shorts.v1alpha1.ShortedStocksService/CompareFundSnapshots",
  "/shorts.v1alpha1.ShortedStocksService/GetAnnouncement",
  "/shorts.v1alpha1.ShortedStocksService/GetAvailableDates",
  "/shorts.v1alpha1.ShortedStocksService/GetBacktestRun",
  "/shorts.v1alpha1.ShortedStocksService/GetBattlegroundStocks",
  "/shorts.v1alpha1.ShortedStocksService/GetCouncilProfile",
  "/shorts.v1alpha1.ShortedStocksService/GetDirectorTrades",
  "/shorts.v1alpha1.ShortedStocksService/GetDividendHistory",
  "/shorts.v1alpha1.ShortedStocksService/GetEconomicSeries",
  "/shorts.v1alpha1.ShortedStocksService/GetEditorialTake",
  "/shorts.v1alpha1.ShortedStocksService/GetFundPortfolio",
  "/shorts.v1alpha1.ShortedStocksService/GetIndustryIntelligence",
  "/shorts.v1alpha1.ShortedStocksService/GetIndustryTreeMap",
  "/shorts.v1alpha1.ShortedStocksService/GetInstitution",
  "/shorts.v1alpha1.ShortedStocksService/GetMarketByDate",
  "/shorts.v1alpha1.ShortedStocksService/GetMarketNews",
  "/shorts.v1alpha1.ShortedStocksService/GetNews",
  "/shorts.v1alpha1.ShortedStocksService/GetOwnershipActivity",
  "/shorts.v1alpha1.ShortedStocksService/GetOwnershipFlows",
  "/shorts.v1alpha1.ShortedStocksService/GetOwnershipMap",
  "/shorts.v1alpha1.ShortedStocksService/GetOwnershipOverview",
  "/shorts.v1alpha1.ShortedStocksService/GetPeerComparison",
  "/shorts.v1alpha1.ShortedStocksService/GetPoliticianExplorerProfile",
  "/shorts.v1alpha1.ShortedStocksService/GetStock",
  "/shorts.v1alpha1.ShortedStocksService/GetStockData",
  "/shorts.v1alpha1.ShortedStocksService/GetStockDetails",
  "/shorts.v1alpha1.ShortedStocksService/GetStockFinancialHighlights",
  "/shorts.v1alpha1.ShortedStocksService/GetStockFundSeries",
  "/shorts.v1alpha1.ShortedStocksService/GetStockFundamentals",
  "/shorts.v1alpha1.ShortedStocksService/GetStockGraph",
  "/shorts.v1alpha1.ShortedStocksService/GetStockNews",
  "/shorts.v1alpha1.ShortedStocksService/GetStockOwnership",
  "/shorts.v1alpha1.ShortedStocksService/GetStockPrices",
  "/shorts.v1alpha1.ShortedStocksService/GetStockSignals",
  "/shorts.v1alpha1.ShortedStocksService/GetStockStrategyFit",
  "/shorts.v1alpha1.ShortedStocksService/GetStockVerdict",
  "/shorts.v1alpha1.ShortedStocksService/GetStrategyDataStatus",
  "/shorts.v1alpha1.ShortedStocksService/GetStrategyPicks",
  "/shorts.v1alpha1.ShortedStocksService/GetStrategyVersion",
  "/shorts.v1alpha1.ShortedStocksService/GetSuburbMetricColumns",
  "/shorts.v1alpha1.ShortedStocksService/GetSuburbProfile",
  "/shorts.v1alpha1.ShortedStocksService/GetTopShorts",
  "/shorts.v1alpha1.ShortedStocksService/GetWeeklyReport",
  "/shorts.v1alpha1.ShortedStocksService/ListCouncils",
  "/shorts.v1alpha1.ShortedStocksService/ListDistinctiveHoldings",
  "/shorts.v1alpha1.ShortedStocksService/ListEconomicSeries",
  "/shorts.v1alpha1.ShortedStocksService/ListEditorialTakes",
  "/shorts.v1alpha1.ShortedStocksService/ListFundPositionChanges",
  "/shorts.v1alpha1.ShortedStocksService/ListFunds",
  "/shorts.v1alpha1.ShortedStocksService/ListInstitutions",
  "/shorts.v1alpha1.ShortedStocksService/ListMarketMoves",
  "/shorts.v1alpha1.ShortedStocksService/ListPoliticianStocks",
  "/shorts.v1alpha1.ShortedStocksService/ListStateCompanies",
  "/shorts.v1alpha1.ShortedStocksService/ListStateSuburbs",
  "/shorts.v1alpha1.ShortedStocksService/ListStockPoliticians",
  "/shorts.v1alpha1.ShortedStocksService/ListStockRegisters",
  "/shorts.v1alpha1.ShortedStocksService/ListStrategies",
  "/shorts.v1alpha1.ShortedStocksService/ListStrategyEvidence",
  "/shorts.v1alpha1.ShortedStocksService/ListStrategyVersions",
  "/shorts.v1alpha1.ShortedStocksService/ListSubstantialNotices",
  "/shorts.v1alpha1.ShortedStocksService/ScreenStocks",
  "/shorts.v1alpha1.ShortedStocksService/SearchStocks",
  "/shorts.v1alpha1.StockService/GetDirectorTrades",
  "/shorts.v1alpha1.StockService/GetDividendHistory",
  "/shorts.v1alpha1.StockService/GetPeerComparison",
  "/shorts.v1alpha1.StockService/GetStock",
  "/shorts.v1alpha1.StockService/GetStockData",
  "/shorts.v1alpha1.StockService/GetStockDetails",
  "/shorts.v1alpha1.StockService/GetStockFinancialHighlights",
  "/shorts.v1alpha1.StockService/GetStockFundamentals",
  "/shorts.v1alpha1.StockService/GetStockGraph",
  "/shorts.v1alpha1.StockService/GetStockPrices",
  "/shorts.v1alpha1.StockService/GetStockSignals",
  "/shorts.v1alpha1.StockService/GetStockVerdict",
  "/shorts.v1alpha1.StrategyService/GetBacktestRun",
  "/shorts.v1alpha1.StrategyService/GetStockStrategyFit",
  "/shorts.v1alpha1.StrategyService/GetStrategyDataStatus",
  "/shorts.v1alpha1.StrategyService/GetStrategyPicks",
  "/shorts.v1alpha1.StrategyService/GetStrategyVersion",
  "/shorts.v1alpha1.StrategyService/ListStrategies",
  "/shorts.v1alpha1.StrategyService/ListStrategyEvidence",
  "/shorts.v1alpha1.StrategyService/ListStrategyVersions",
];

test("the allowlist is exactly the reviewed set of public reads", () => {
  assert.deepEqual(publicReadPaths(), REVIEWED_PUBLIC_READS);
});

/**
 * Maps `package.Service/Method` to whether the method's block carries the
 * VISIBILITY_PUBLIC annotation, for every rpc in the given proto directory.
 */
function protoRpcVisibility(dir) {
  const visibility = new Map();
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".proto"))) {
    const text = readFileSync(join(dir, file), "utf8");
    const pkg = /^package\s+([\w.]+)\s*;/m.exec(text)?.[1];
    if (!pkg) continue;
    const services = [...text.matchAll(/^service\s+(\w+)\s*\{/gm)];
    for (const rpc of text.matchAll(/^\s*rpc\s+(\w+)\s*\(/gm)) {
      const service = services.filter((s) => s.index < rpc.index).pop();
      if (!service) continue;
      const rest = text.slice(rpc.index + rpc[0].length);
      const next = rest.search(/^\s*(rpc|service|message|enum)\b/m);
      const block = next === -1 ? rest : rest.slice(0, next);
      visibility.set(`${pkg}.${service[1]}/${rpc[1]}`, /VISIBILITY_PUBLIC/.test(block));
    }
  }
  return visibility;
}

test("every allowlisted shorts read is a public method in the proto", () => {
  const visibility = protoRpcVisibility(fileURLToPath(new URL("../../proto/shortedapi/shorts/v1alpha1/", import.meta.url)));
  const shorts = publicReadPaths().filter((path) => path.startsWith("/shorts.v1alpha1."));
  // Listed for prewarm.js and the /edge/v1 news routes. The current protos
  // do not define them.
  const undefinedInProto = ["/shorts.v1alpha1.ShortedStocksService/GetAnnouncement", "/shorts.v1alpha1.ShortedStocksService/GetNews"];

  for (const path of shorts) {
    const key = path.slice(1);
    if (undefinedInProto.includes(path)) {
      assert.equal(visibility.has(key), false, `${key} is now defined; remove it from this list`);
      continue;
    }
    assert.equal(visibility.get(key), true, `${key} must be defined and VISIBILITY_PUBLIC`);
  }
});

test("every allowlisted market-data read is a method in its proto", () => {
  const visibility = protoRpcVisibility(fileURLToPath(new URL("../../proto/marketdata/v1/", import.meta.url)));
  for (const path of publicReadPaths().filter((p) => p.startsWith("/marketdata.v1."))) {
    assert.ok(visibility.has(path.slice(1)), `${path} must be defined in the market-data proto`);
  }
});

test("market-data reads bypass a warm public entry when credentials are present", async () => {
  const path = "/marketdata.v1.MarketDataService/GetStockPrice";
  const body = JSON.stringify({ stock_code: "SHR2" });

  await withEdge(jsonOrigin, async ({ send, state }) => {
    const first = await send(rpc(path, body));
    assert.equal(first.headers.get("X-Shorted-Cache"), "MISS");
    const firstBody = await first.text();

    const member = await send(rpc(path, body, { "X-API-Key": "caller-a" }));
    assert.equal(member.headers.get("X-Shorted-Cache"), "BYPASS");
    assert.notEqual(await member.text(), firstBody);

    const anonymous = await send(rpc(path, body));
    assert.equal(anonymous.headers.get("X-Shorted-Cache"), "HIT");
    assert.equal(await anonymous.text(), firstBody);

    assert.equal(state.originCalls.length, 2);
    assert.equal(state.cacheWrites.length, 1);
    assert.ok(state.cacheWrites[0].includes("_cv=v1"));
    assert.ok(!state.cacheWrites[0].includes("caller-a"));
  });
});

test("a read outside the allowlist is never served from a seeded tier", async () => {
  const body = JSON.stringify({ item: "seeded" });
  const bodyHash = await sha256Hex(body);
  for (const path of [`${SHORTS}/ExampleWrite`, "/marketdata.v1.MarketDataService/ExampleWrite"]) {
    await withEdge(jsonOrigin, async ({ send, state }) => {
      // The entries a cacheable request for this path would read.
      state.cacheStore.set(`${API}${path}?_cv=v1&_bh=${bodyHash}`, new Response("seeded", {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
      const pathClean = path.replace(/\//g, "_").replace(/^_/, "");
      state.kvStore.set(`${KV_PREFIX}v1:${pathClean}:${bodyHash}`, "seeded");

      const response = await send(rpc(path, body, { Authorization: "Bearer caller-a" }));
      assert.equal(response.headers.get("X-Shorted-Cache"), "BYPASS", path);
      assert.equal((await response.json()).echoed, body, path);
      assert.equal(state.originCalls.length, 1, path);
      assert.deepEqual(state.kvReads.filter(isPrewarmKey), [], path);
    });
  }
});

// PR-18: the two public backtest reads are allowlisted under both services, and the private
// backtest and comparison reads never are. The anchored list keeps a private read out even
// when its name ends like a public one, and the private rpcs share no cache entry.
test("the backtest reads are public and the private backtest reads are never cached", () => {
  for (const service of ["shorts.v1alpha1.StrategyService", "shorts.v1alpha1.ShortedStocksService"]) {
    assert.equal(isPublicReadEndpoint(`/${service}/GetBacktestRun`), true, service);
    assert.equal(isPublicReadEndpoint(`/${service}/ListStrategyEvidence`), true, service);
    for (const method of ["ListBacktestTrades", "CompareStrategies", "GetViewerStrategyPicks", "ListStrategySignalEvents", "SaveStrategy", "ListSavedStrategies"]) {
      assert.equal(isPublicReadEndpoint(`/${service}/${method}`), false, `${service}/${method}`);
    }
  }
  assert.equal(isPublicReadEndpoint("/shorts.v1alpha1.StrategyService/GetBacktestRunExtra"), false);
  assert.equal(isPublicReadEndpoint("/shorts.v1alpha1.StrategyService/GetViewerStrategyPicks"), false);
});

test("only anonymous public backtest reads are cacheable", () => {
  const request = (headers) =>
    new Request(`${API}/shorts.v1alpha1.StrategyService/GetBacktestRun`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ strategyId: "crowded-short-breakout" }),
    });
  const path = "/shorts.v1alpha1.StrategyService/GetBacktestRun";
  assert.equal(isCacheableRpc(request({}), path), true);
  assert.equal(isCacheableRpc(request({ authorization: "Bearer x" }), path), false);
  const privatePath = "/shorts.v1alpha1.StrategyService/ListBacktestTrades";
  assert.equal(isCacheableRpc(request({ "x-user-id": "u1" }), privatePath), false);
  assert.equal(isCacheableRpc(request({ "x-internal-secret": "s" }), privatePath), false);
});

test("public stock detail, politicians, market moves, and editorial reads keep their anonymous TTLs", async () => {
  const defaults = {
    cacheTtlDefault: 60,
    cacheTtlTopShorts: 300,
    cacheTtlStockData: 180,
    cacheTtlNews: 300,
    cacheTtlPublicDaily: 86400,
  };
  const cases = [
    ["/shorts.v1alpha1.StockService/GetStockVerdict", JSON.stringify({ productCode: "BHP" }), 180],
    ["/shorts.v1alpha1.StockService/GetStockSignals", JSON.stringify({ stockCode: "BHP", limit: 10 }), 180],
    ["/shorts.v1alpha1.StockService/GetStockGraph", JSON.stringify({ stockCode: "BHP", limit: 20 }), 180],
    ["/shorts.v1alpha1.PoliticiansService/ListStockPoliticians", JSON.stringify({ stockCode: "BHP", currentOnly: true }), 300],
    ["/shorts.v1alpha1.PoliticiansService/ListPoliticianStocks", JSON.stringify({ limit: 50, currentOnly: true }), 300],
    ["/shorts.v1alpha1.MarketService/ListMarketMoves", JSON.stringify({ limit: 20 }), 300],
    ["/shorts.v1alpha1.NewsService/ListEditorialTakes", JSON.stringify({ limit: 20 }), 300],
  ];

  for (const [path, body, expectedTtl] of cases) {
    assert.equal(resolveShortsTtl(path, defaults), expectedTtl, path);
    await withEdge(jsonOrigin, async ({ send, state }) => {
      const member = await send(rpc(path, body, { Authorization: "Bearer caller-a" }));
      assert.equal(member.headers.get("X-Shorted-Cache"), "BYPASS", path);
      const first = await send(rpc(path, body));
      assert.equal(first.headers.get("X-Shorted-Cache"), "MISS", path);
      const firstBody = await first.text();

      const second = await send(rpc(path, body));
      assert.equal(second.headers.get("X-Shorted-Cache"), "HOT", path);
      assert.equal(await second.text(), firstBody, path);
      assert.equal(state.originCalls.length, 2, path);
      assert.equal(state.cacheWrites.length, 1, path);
      assert.ok(!state.cacheWrites[0].includes("caller-a"), path);
    });
  }
});

test("unary Connect-Web JSON POSTs hit cache on allowlisted reads while streaming and non-allowlisted bypass", async () => {
  const path = `${SHORTS}/GetTopShorts`;
  const body = JSON.stringify({ period: "3m", limit: 10, summary_only: true });
  await withEdge(jsonOrigin, async ({ send, state }) => {
    const first = await send(rpc(path, body, { "connect-protocol-version": "1" }));
    assert.equal(first.headers.get("X-Shorted-Cache"), "MISS");
    const second = await send(rpc(path, body, { "connect-protocol-version": "1" }));
    assert.equal(second.headers.get("X-Shorted-Cache"), "HOT");
    assert.equal(await second.text(), await first.text());
    assert.equal(state.originCalls.length, 1);

    // Connect streaming envelope (application/connect+json) must bypass.
    const streaming = await send(new Request(`${API}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/connect+json",
        "connect-protocol-version": "1",
      },
      body,
    }));
    assert.equal(streaming.headers.get("X-Shorted-Cache"), "BYPASS");

    // Non-allowlisted RPC with connect-protocol-version: 1 must still bypass.
    const unlisted = await send(
      rpc("/shorts.v1alpha1.ExampleService/PrivateRead", body, { "connect-protocol-version": "1" }),
    );
    assert.equal(unlisted.headers.get("X-Shorted-Cache"), "BYPASS");
    assert.equal(state.originCalls.length, 3);
  });
});

test("fundamentals, state suburb index, and council list reads are allowlisted with daily TTLs", async () => {
  const defaults = {
    cacheTtlDefault: 300,
    cacheTtlTopShorts: 1800,
    cacheTtlStockData: 900,
    cacheTtlNews: 600,
    cacheTtlPublicDaily: 3600,
  };
  const cases = [
    ["/shorts.v1alpha1.StockService/GetStockFundamentals", JSON.stringify({ productCode: "BHP" }), 1800],
    ["/shorts.v1alpha1.HousingService/ListStateSuburbs", JSON.stringify({ stateCode: "NSW", limit: 5000 }), 3600],
    ["/shorts.v1alpha1.HousingService/ListCouncils", JSON.stringify({ stateCode: "NSW" }), 3600],
  ];
  for (const [path, body, expectedTtl] of cases) {
    assert.equal(resolveShortsTtl(path, defaults), expectedTtl, path);
    await withEdge(jsonOrigin, async ({ send, state }) => {
      const first = await send(rpc(path, body, { "connect-protocol-version": "1" }));
      assert.equal(first.headers.get("X-Shorted-Cache"), "MISS", path);
      const second = await send(rpc(path, body, { "connect-protocol-version": "1" }));
      assert.equal(second.headers.get("X-Shorted-Cache"), "HOT", path);
      assert.equal(state.originCalls.length, 1, path);
    });
  }
});

test("unary Connect binary proto POSTs hit HOT/HIT/KV cleanly and stay isolated from JSON", async () => {
  const path = "/shorts.v1alpha1.StockService/GetDirectorTrades";
  const reqBytes = new Uint8Array([0x0a, 0x03, 0x42, 0x48, 0x50]); // field 1 = "BHP"
  const protoReply = new Uint8Array([0x0a, 0x05, 0x01, 0x02, 0x03, 0x04, 0x05]);
  const jsonReply = JSON.stringify({ trades: [{ stockCode: "BHP" }] });

  const protoReq = (extraHeaders = {}) =>
    new Request(`${API}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/proto",
        "connect-protocol-version": "1",
        ...extraHeaders,
      },
      body: reqBytes.slice(),
    });

  // Gate checks: unary Connect proto is allowed; streaming, compressed, or authenticated bypass.
  assert.equal(isCacheableRpc(protoReq(), path), true);
  assert.equal(isCacheableRpc(protoReq({ authorization: "Bearer member" }), path), false);
  assert.equal(isCacheableRpc(protoReq({ "content-encoding": "gzip" }), path), false);
  assert.equal(
    isCacheableRpc(
      new Request(`${API}${path}`, {
        method: "POST",
        headers: { "content-type": "application/connect+proto", "connect-protocol-version": "1" },
        body: reqBytes.slice(),
      }),
      path,
    ),
    false,
  );

  await withEdge(
    (_call, _ordinal, headers) => {
      if (headers.get("content-type") === "application/proto") {
        return new Response(protoReply.slice(), {
          status: 200,
          headers: {
            "content-type": "application/proto",
            "x-flaggr-flags": "shorts-api-vke-primary=true",
            "access-control-expose-headers": "X-Flaggr-Flags, X-Shorted-Origin",
          },
        });
      }
      return new Response(jsonReply, {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
    async ({ send, state }) => {
      // 1. Cold unary proto -> MISS, populates hot + Cache API + KV (under :proto: key)
      const miss = await send(protoReq());
      assert.equal(miss.headers.get("X-Shorted-Cache"), "MISS");
      assert.equal(miss.headers.get("Content-Type"), "application/proto");
      assert.equal(miss.headers.get("X-Flaggr-Flags"), "shorts-api-vke-primary=true");
      assert.match(miss.headers.get("Server-Timing") ?? "", /edge;desc="MISS"/);
      assert.match(miss.headers.get("Access-Control-Expose-Headers") ?? "", /X-Shorted-Cache/);
      assert.match(miss.headers.get("Access-Control-Expose-Headers") ?? "", /Server-Timing/);
      assert.deepEqual(new Uint8Array(await miss.arrayBuffer()), protoReply);
      assert.equal(state.originCalls.length, 1);
      assert.equal(state.cacheWrites.length, 1);
      assert.ok(state.cacheWrites[0].includes("_fmt=proto"));
      assert.equal(state.kvWrites.length, 1);
      assert.ok(state.kvWrites[0].includes(":proto:"));

      // 2. Same isolate repeat -> HOT with identical binary bytes + flag header + Server-Timing
      const hot = await send(protoReq());
      assert.equal(hot.headers.get("X-Shorted-Cache"), "HOT");
      assert.match(hot.headers.get("Server-Timing") ?? "", /edge;desc="HOT"/);
      assert.equal(hot.headers.get("Content-Type"), "application/proto");
      assert.equal(hot.headers.get("X-Flaggr-Flags"), "shorts-api-vke-primary=true");
      assert.deepEqual(new Uint8Array(await hot.arrayBuffer()), protoReply);
      assert.equal(state.originCalls.length, 1);

      // 3. Cold isolate with warm Cache API -> HIT (and promotes to hot cache)
      const { default: isolateCacheHit } = await import("./worker.js?proto-hit=1");
      const hit = await send(protoReq(), isolateCacheHit);
      assert.equal(hit.headers.get("X-Shorted-Cache"), "HIT");
      assert.equal(hit.headers.get("Content-Type"), "application/proto");
      assert.deepEqual(new Uint8Array(await hit.arrayBuffer()), protoReply);
      const promotedHot = await send(protoReq(), isolateCacheHit);
      assert.equal(promotedHot.headers.get("X-Shorted-Cache"), "HOT");
      assert.equal(state.originCalls.length, 1);

      // 4. Cold isolate + cold Cache API -> KV binary ArrayBuffer hit
      state.cacheStore.clear();
      const { default: isolateKvHit } = await import("./worker.js?proto-kv=1");
      const kvHit = await send(protoReq(), isolateKvHit);
      assert.equal(kvHit.headers.get("X-Shorted-Cache"), "KV");
      assert.equal(kvHit.headers.get("Content-Type"), "application/proto");
      assert.deepEqual(new Uint8Array(await kvHit.arrayBuffer()), protoReply);
      assert.equal(state.originCalls.length, 1);

      // 5. Same RPC with JSON and identical raw bytes MUST NOT collide with proto cache
      const jsonMiss = await send(
        new Request(`${API}${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", "connect-protocol-version": "1" },
          body: reqBytes.slice(),
        }),
      );
      assert.equal(jsonMiss.headers.get("X-Shorted-Cache"), "MISS");
      assert.equal(await jsonMiss.text(), jsonReply);
      assert.equal(state.originCalls.length, 2);

      // 6. Authenticated proto request MUST bypass
      const authed = await send(protoReq({ authorization: "Bearer member" }));
      assert.equal(authed.headers.get("X-Shorted-Cache"), "BYPASS");
      assert.equal(state.originCalls.length, 3);
    },
  );
});

test("suburb/council profiles, screener, economy series, and editorial takes are allowlisted with KV and TTLs", async () => {
  const defaults = {
    cacheTtlDefault: 300,
    cacheTtlTopShorts: 1800,
    cacheTtlStockData: 900,
    cacheTtlNews: 600,
    cacheTtlPublicDaily: 3600,
  };
  const cases = [
    ["/shorts.v1alpha1.HousingService/GetSuburbProfile", 3600],
    ["/shorts.v1alpha1.HousingService/GetCouncilProfile", 3600],
    ["/shorts.v1alpha1.EconomyService/GetEconomicSeries", 3600],
    ["/shorts.v1alpha1.ScreenerService/ScreenStocks", 1800],
    ["/shorts.v1alpha1.NewsService/GetEditorialTake", 600],
    ["/shorts.v1alpha1.StrategyService/GetStockStrategyFit", 1800],
  ];
  for (const [path, expectedTtl] of cases) {
    assert.equal(isPublicReadEndpoint(path), true, path);
    assert.equal(isKvCacheableEndpoint(path), true, path);
    assert.equal(resolveShortsTtl(path, defaults), expectedTtl, path);
  }
});

test("every proto prewarm endpoint is allowlisted and writes the exact :proto: KV key the worker reads", async () => {
  assert.ok(PROTO_PREWARM_ENDPOINTS.length >= 20);
  for (const endpoint of PROTO_PREWARM_ENDPOINTS) {
    assert.equal(isPublicReadEndpoint(endpoint.path), true, endpoint.path);
    assert.equal(isKvCacheableEndpoint(endpoint.path), true, endpoint.path);

    const payload = encodeProtoPayload(endpoint);
    assert.ok(payload instanceof Uint8Array);
    const written = await buildProtoKvKey(endpoint, "v1");
    assert.ok(written.startsWith("prewarm:v1:proto:"), written);

    const protoReq = new Request(`${API}${endpoint.path}`, {
      method: "POST",
      headers: { "content-type": "application/proto", "connect-protocol-version": "1" },
      body: payload,
    });
    const read = await buildKvCacheKey(protoReq, endpoint.path, "v1");
    assert.equal(written, read, endpoint.path);
  }
});
