/**
 * Shorted KV Pre-Warm Worker
 *
 * Populates the edge KV cache with hot responses after daily ASIC data sync.
 * Runs once per day via Cloudflare cron trigger at 12 PM UTC (2h after daily sync).
 * All users worldwide then read from KV instead of hitting origin.
 *
 * Trigger: Cloudflare Workers Cron Trigger (primary) or HTTP POST (manual)
 * Endpoints warmed:
 *   - Shorts API: GetTopShorts (1m, 3m, 6m, 1y) — 4 entries
 *                   GetIndustryTreeMap (3m, 6m)    — 2 entries
 *                   GetStock (top 10 ASX stocks)    — 10 entries
 *   - Market Data: GetStockPrice (top 10 stocks)    — 10 entries
 *                   GetHistoricalPrices (top 5)       — 5 entries
 *                   GetMultipleStockPrices             — 1 entry (top 20)
 *
 * This worker does NOT serve user traffic — it's invoked by scheduler only.
 */

const PREWARM_KV = "SHORTED_EDGE_CACHE"; // KV namespace binding name
const CACHE_VERSION_KEY = "control:cache-version";
const DEFAULT_CACHE_VERSION = "v1";

const STOCK_DETAIL_PREWARM_CODES = ["CBA", "BHP", "PLS", "LYC", "MIN", "ANZ", "WBC", "RIO", "CSL", "FMG"];
const TOP_PROTO_STOCK_CODES = ["CBA", "BHP", "PLS", "LYC", "MIN"];

// Canonical proto3 field schemas for hot unary Connect binary RPCs prewarmed
// alongside JSON so browser Connect-ES clients hit KV on cold PoPs.
const PROTO_REQUEST_SCHEMAS = {
  "/shorts.v1alpha1.ShortedStocksService/GetTopShorts": [
    { key: "period", field: 1, type: "string" },
    { key: "limit", field: 2, type: "varint" },
    { key: "offset", field: 3, type: "varint" },
    { key: "summary_only", field: 4, type: "bool" },
  ],
  "/shorts.v1alpha1.ShortedStocksService/GetIndustryTreeMap": [
    { key: "period", field: 1, type: "string" },
    { key: "limit", field: 2, type: "varint" },
  ],
  "/shorts.v1alpha1.ShortedStocksService/GetAvailableDates": [],
  "/shorts.v1alpha1.ShortedStocksService/GetStock": [
    { key: "product_code", field: 1, type: "string" },
  ],
  "/shorts.v1alpha1.ShortedStocksService/GetStockDetails": [
    { key: "product_code", field: 1, type: "string" },
  ],
  "/shorts.v1alpha1.ShortedStocksService/GetStockData": [
    { key: "product_code", field: 1, type: "string" },
    { key: "period", field: 2, type: "string" },
  ],
  "/shorts.v1alpha1.EconomyService/ListEconomicSeries": [],
  "/marketdata.v1.MarketDataService/GetStockPrice": [
    { key: "stock_code", field: 1, type: "string" },
  ],
  "/marketdata.v1.MarketDataService/GetHistoricalPrices": [
    { key: "stock_code", field: 1, type: "string" },
    { key: "period", field: 2, type: "string" },
  ],
};

function encodeVarint(value, out) {
  let n = value >>> 0;
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
}

/**
 * Minimal proto3 canonical encoder for the hot prewarm request messages.
 * Omitting default zero/empty/false values matches Connect-ES wire output.
 */
export function encodeProtoPayload(endpoint) {
  const schema = PROTO_REQUEST_SCHEMAS[endpoint.path];
  if (!schema) {
    throw new Error(`No proto schema registered for ${endpoint.path}`);
  }
  const bytes = [];
  const body = endpoint.body || {};
  const textEncoder = new TextEncoder();
  for (const spec of schema) {
    const val = body[spec.key];
    if (spec.type === "string") {
      if (typeof val !== "string" || val.length === 0) continue;
      const encoded = textEncoder.encode(val);
      encodeVarint((spec.field << 3) | 2, bytes);
      encodeVarint(encoded.length, bytes);
      for (const b of encoded) bytes.push(b);
    } else if (spec.type === "varint") {
      if (typeof val !== "number" || val === 0) continue;
      encodeVarint((spec.field << 3) | 0, bytes);
      encodeVarint(val, bytes);
    } else if (spec.type === "bool") {
      if (!val) continue;
      encodeVarint((spec.field << 3) | 0, bytes);
      bytes.push(1);
    }
  }
  return new Uint8Array(bytes);
}

// High-traffic unary Connect binary (`application/proto`) RPCs invoked by the
// browser Connect-ES client. Partitioned in KV under `prewarm:<ver>:proto:...`.
export const PROTO_PREWARM_ENDPOINTS = [
  { path: "/shorts.v1alpha1.ShortedStocksService/GetTopShorts", body: { period: "1m", limit: 10, summary_only: true }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetTopShorts", body: { period: "3m", limit: 10, summary_only: true }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetTopShorts", body: { period: "6m", limit: 10, summary_only: true }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetTopShorts", body: { period: "1y", limit: 10, summary_only: true }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetIndustryTreeMap", body: { period: "3m", limit: 20 }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetIndustryTreeMap", body: { period: "6m", limit: 20 }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetAvailableDates", body: {}, origin: "shorts" },
  { path: "/shorts.v1alpha1.EconomyService/ListEconomicSeries", body: {}, origin: "shorts" },
  ...TOP_PROTO_STOCK_CODES.flatMap((code) => [
    { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: code }, origin: "shorts" },
    { path: "/shorts.v1alpha1.ShortedStocksService/GetStockDetails", body: { product_code: code }, origin: "shorts" },
    { path: "/shorts.v1alpha1.ShortedStocksService/GetStockData", body: { product_code: code, period: "3m" }, origin: "shorts" },
    { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: code }, origin: "market" },
  ]),
];

// Hot endpoints to pre-warm after daily sync
export const PREWARM_ENDPOINTS = [
  // Top shorts — most important, all periods (4 entries)
  { path: "/shorts.v1alpha1.ShortedStocksService/GetTopShorts", body: { period: "1m", limit: 10, summary_only: true }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetTopShorts", body: { period: "3m", limit: 10, summary_only: true }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetTopShorts", body: { period: "6m", limit: 10, summary_only: true }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetTopShorts", body: { period: "1y", limit: 10, summary_only: true }, origin: "shorts" },
  // Industry treemap (2 entries)
  { path: "/shorts.v1alpha1.ShortedStocksService/GetIndustryTreeMap", body: { period: "3m", limit: 20 }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetIndustryTreeMap", body: { period: "6m", limit: 20 }, origin: "shorts" },
  // Weekly report (2 periods — heavy endpoint, worth pre-warming)
  { path: "/shorts.v1alpha1.ShortedStocksService/GetWeeklyReport", body: { period: "1w" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetWeeklyReport", body: { period: "4w" }, origin: "shorts" },
  // Available dates (static — only changes when new ASIC data is released)
  { path: "/shorts.v1alpha1.ShortedStocksService/GetAvailableDates", body: {}, origin: "shorts" },
  // Top 20 individual stocks (most watched — expanded from 10)
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "CBA" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "BHP" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "PLS" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "LYC" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "MIN" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "NCM" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "ANZ" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "WBC" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "RIO" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "CSL" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "FMG" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "WOW" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "TLS" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "NAB" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "MQG" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "WES" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "SUN" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "ALQ" }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetStock", body: { product_code: "BXB" }, origin: "shorts" },
  // Detail page RPCs: these sit behind the most expensive user-facing stock pages.
  ...STOCK_DETAIL_PREWARM_CODES.flatMap((code) => [
    { path: "/shorts.v1alpha1.ShortedStocksService/GetStockDetails", body: { product_code: code }, origin: "shorts" },
    { path: "/shorts.v1alpha1.ShortedStocksService/GetStockData", body: { product_code: code, period: "3m" }, origin: "shorts" },
    { path: "/shorts.v1alpha1.ShortedStocksService/GetStockNews", body: { stock_code: code, limit: 10 }, origin: "shorts" },
  ]),
  // Market news (2 entries — news is highly cacheable)
  { path: "/shorts.v1alpha1.ShortedStocksService/GetNews", body: { limit: 20 }, origin: "shorts" },
  { path: "/shorts.v1alpha1.ShortedStocksService/GetAnnouncement", body: { limit: 20 }, origin: "shorts" },
  // Market data — latest prices for top 20 stocks
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "CBA" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "BHP" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "PLS" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "LYC" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "MIN" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "NCM" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "ANZ" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "WBC" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "RIO" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "CSL" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "FMG" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "WOW" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "TLS" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "NAB" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "MQG" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "WES" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "SUN" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "ALQ" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetStockPrice", body: { stock_code: "BXB" }, origin: "market" },
  // Historical prices (top 10)
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "CBA", period: "3m" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "BHP", period: "3m" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "PLS", period: "3m" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "LYC", period: "3m" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "MIN", period: "3m" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "NCM", period: "3m" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "ANZ", period: "3m" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "WBC", period: "3m" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "RIO", period: "3m" }, origin: "market" },
  { path: "/marketdata.v1.MarketDataService/GetHistoricalPrices", body: { stock_code: "CSL", period: "3m" }, origin: "market" },
  // Bulk price fetch (already covers top 20)
  { path: "/marketdata.v1.MarketDataService/GetMultipleStockPrices", body: { stock_codes: ["CBA", "BHP", "PLS", "LYC", "MIN", "NCM", "ANZ", "WBC", "RIO", "CSL", "FMG", "QAN", "WOW", "TLS", "NAB", "MQG", "WES", "SUN", "ALQ", "BXB"] }, origin: "market" },
];

const worker = {
  // HTTP handler — for manual or scheduler-triggered pre-warm
  async fetch(request, env, ctx) {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const secret=request.headers.get("x-prewarm-secret");
    if (!env.PREWARM_SECRET || secret !== env.PREWARM_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }

    const origins = {
      shorts: env.SHORTS_API_ORIGIN,
      market: env.MARKET_DATA_ORIGIN,
    };
    if (!origins.shorts) {
      return new Response("SHORTS_API_ORIGIN not configured", { status: 500 });
    }

    const results = await prewarmAll(env, origins);

    const summary = {
      timestamp: new Date().toISOString(),
      cacheVersion: results.cacheVersion,
      total: results.length,
      succeeded: results.filter(r => r.ok).length,
      failed: results.filter(r => !r.ok).length,
      entries: results,
    };

    const status = summary.failed === 0 ? 200 : 207;
    return new Response(JSON.stringify(summary, null, 2), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  },

  // Cron trigger handler — Cloudflare Workers Cron Trigger invokes this
  // Runs once per day at 12 PM UTC (2 hours after daily sync completes)
  async scheduled(controller, env, ctx) {
    const origins = {
      shorts: env.SHORTS_API_ORIGIN,
      market: env.MARKET_DATA_ORIGIN,
    };
    await prewarmAll(env, origins);
  },
};

export default worker;

/**
 * Fetch all pre-warm endpoints and write to KV.
 * @param {object} env - Worker env bindings
 * @param {object} origins - Dict of { shorts: string, market: string }
 */
async function prewarmAll(env, origins) {
  const kv = env[PREWARM_KV];
  if (!kv) {
    throw new Error(`KV namespace ${PREWARM_KV} not bound`);
  }

  const cacheVersion = await getCacheVersion(kv);
  const results = [];
  results.cacheVersion = cacheVersion;

  let useVkePrimary =
    String(env.SHORTS_VKE_PRIMARY_ENABLED || "").toLowerCase() === "true" &&
    typeof env.SHORTS_API_PRIMARY_ORIGIN === "string" &&
    env.SHORTS_API_PRIMARY_ORIGIN.trim().length > 0;
  if (
    typeof env.SHORTS_API_PRIMARY_ORIGIN === "string" &&
    env.SHORTS_API_PRIMARY_ORIGIN.trim().length > 0 &&
    typeof env.FLAGGR_API_KEY === "string" &&
    env.FLAGGR_API_KEY.trim().length > 0 &&
    typeof env.FLAGGR_SERVICE_ID === "string" &&
    env.FLAGGR_SERVICE_ID.trim().length > 0
  ) {
    try {
      const apiUrl = String(env.FLAGGR_API_URL || "https://flaggr.dev").trim().replace(/\/+$/, "");
      const fResp = await fetch(`${apiUrl}/api/flags/evaluate`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.FLAGGR_API_KEY.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          flagKey: String(env.SHORTS_VKE_FLAGGR_KEY || "shorts-api-vke-primary").trim(),
          serviceId: env.FLAGGR_SERVICE_ID.trim(),
          environment: String(env.FLAGGR_ENVIRONMENT || "production").trim(),
          defaultValue: useVkePrimary,
          context: { targetingKey: "edge-prewarm" },
        }),
        signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(1000)
          : undefined,
      });
      if (fResp.ok) {
        const fData = await fResp.json();
        if (fData && typeof fData.value === "boolean") {
          useVkePrimary = fData.value;
        }
      }
    } catch (_) {
      // Fail safe to static SHORTS_VKE_PRIMARY_ENABLED default.
    }
  }
  const vkePrimary = useVkePrimary ? env.SHORTS_API_PRIMARY_ORIGIN.trim().replace(/\/+$/, "") : "";

  const targets = [
    ...PREWARM_ENDPOINTS.map((endpoint) => ({ endpoint, mediaFormat: "json" })),
    ...PROTO_PREWARM_ENDPOINTS.map((endpoint) => ({ endpoint, mediaFormat: "proto" })),
  ];

  for (const { endpoint, mediaFormat } of targets) {
    const isProto = mediaFormat === "proto";
    const key = isProto
      ? await buildProtoKvKey(endpoint, cacheVersion)
      : await buildKvKey(endpoint, cacheVersion);
    const origin = origins[endpoint.origin] || origins.shorts;
    if (!origin) {
      results.push({ key, format: mediaFormat, ok: false, error: `No origin for ${endpoint.origin}` });
      continue;
    }
    const payload = isProto ? encodeProtoPayload(endpoint) : JSON.stringify(endpoint.body);
    const reqHeaders = isProto
      ? { "Content-Type": "application/proto", "Connect-Protocol-Version": "1" }
      : { "Content-Type": "application/json" };
    try {
      let resp;
      if (endpoint.origin === "shorts" && useVkePrimary) {
        const vkeHeaders = { ...reqHeaders };
        if (env.VKE_ORIGIN_ACCESS_CLIENT_ID && env.VKE_ORIGIN_ACCESS_CLIENT_SECRET) {
          vkeHeaders["CF-Access-Client-Id"] = env.VKE_ORIGIN_ACCESS_CLIENT_ID;
          vkeHeaders["CF-Access-Client-Secret"] = env.VKE_ORIGIN_ACCESS_CLIENT_SECRET;
        }
        try {
          resp = await fetch(`${vkePrimary}${endpoint.path}`, {
            method: "POST",
            headers: vkeHeaders,
            body: payload,
            signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
              ? AbortSignal.timeout(8000)
              : undefined,
          });
          if (!resp.ok && !resp.headers.get("X-Shorted-Build") && [502, 503, 504, 521, 522, 523, 524, 530].includes(resp.status)) {
            resp = null;
          }
        } catch (_) {
          resp = null;
        }
      }
      if (!resp) {
        resp = await fetch(`${origin}${endpoint.path}`, {
          method: "POST",
          headers: reqHeaders,
          body: payload,
        });
      }

      if (!resp.ok) {
        results.push({ key, format: mediaFormat, ok: false, status: resp.status, error: `HTTP ${resp.status}` });
        continue;
      }

      if (isProto) {
        const buf = await resp.arrayBuffer();
        await kv.put(key, buf, { expirationTtl: 86400 }); // 24h TTL max
        results.push({ key, format: mediaFormat, ok: true, size: buf.byteLength, origin: endpoint.origin });
      } else {
        const text = await resp.text();
        // Expire at midnight UTC — next pre-warm will refresh within 24 hours
        await kv.put(key, text, { expirationTtl: 86400 }); // 24h TTL max
        results.push({ key, format: mediaFormat, ok: true, size: text.length, origin: endpoint.origin });
      }
    } catch (err) {
      results.push({ key, format: mediaFormat, ok: false, error: err.message });
    }
  }

  return results;
}

/**
 * Build a deterministic KV key for a JSON endpoint. Matches buildKvCacheKey in
 * worker.js: the SHA-256 hex of the body text, under the same prefix.
 */
export async function buildKvKey(endpoint, cacheVersion = DEFAULT_CACHE_VERSION) {
  const bodyHash = await hashString(JSON.stringify(endpoint.body));
  const pathClean = endpoint.path.replace(/\//g, "_").replace(/^_/, "");
  return `prewarm:${cacheVersion}:${pathClean}:${bodyHash}`;
}

/**
 * Build a deterministic KV key for a unary Connect binary (`application/proto`)
 * endpoint. Matches buildKvCacheKey in worker.js (`prewarm:<ver>:proto:...`).
 */
export async function buildProtoKvKey(endpoint, cacheVersion = DEFAULT_CACHE_VERSION) {
  const bodyHash = await hashBytes(encodeProtoPayload(endpoint));
  const pathClean = endpoint.path.replace(/\//g, "_").replace(/^_/, "");
  return `prewarm:${cacheVersion}:proto:${pathClean}:${bodyHash}`;
}

async function getCacheVersion(kv) {
  try {
    return await kv.get(CACHE_VERSION_KEY) || DEFAULT_CACHE_VERSION;
  } catch (_) {
    return DEFAULT_CACHE_VERSION;
  }
}

/**
 * SHA-256 hex digest of a string. Must match hashString in worker.js.
 */
async function hashString(text) {
  return hashBytes(new TextEncoder().encode(text));
}

async function hashBytes(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Get seconds until midnight UTC.
 */
function getMidnightUtc() {
  const now = new Date();
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  return Math.round((midnight.getTime() - now.getTime()) / 1000);
}
