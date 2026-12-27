import { gunzipSync, gzipSync } from "node:zlib";

import { Redis as UpstashRedis } from "@upstash/redis";
import Redis from "ioredis";

// Large values are gzip+base64'd before SETEX. The biggest cached payloads
// (top-shorts proto JSON) are megabytes of highly repetitive structure that
// compress ~10:1 — uncompressed they filled the shared cache instance to its
// maxmemory and every subsequent write was rejected with OOM. Values below
// the threshold stay plain JSON; reads handle both forms, so old plain
// entries keep working across a deploy (and old readers treat new compressed
// entries as a cache miss, nothing worse).
const COMPRESS_THRESHOLD_BYTES = 16 * 1024;
const COMPRESSED_PREFIX = "gz64:";

// BigInt replacer: protobuf Timestamp/int64 fields come back as BigInt and
// default JSON.stringify throws on them. Stringify to a plain
// number-as-string — read paths already coerce to Number or string.
const bigintReplacer = (_key: string, value: unknown): unknown =>
  typeof value === "bigint" ? value.toString() : value;

export function serializeCacheValue(data: unknown): string {
  const json = JSON.stringify(data, bigintReplacer);
  if (json.length < COMPRESS_THRESHOLD_BYTES) return json;
  return (
    COMPRESSED_PREFIX + gzipSync(Buffer.from(json, "utf8")).toString("base64")
  );
}

export function deserializeCacheValue<T>(raw: string): T {
  if (raw.startsWith(COMPRESSED_PREFIX)) {
    const json = gunzipSync(
      Buffer.from(raw.slice(COMPRESSED_PREFIX.length), "base64"),
    ).toString("utf8");
    return JSON.parse(json) as T;
  }
  return JSON.parse(raw) as T;
}

// In-memory fallback for development when no Redis is configured
class InMemoryCache {
  private cache = new Map<string, { value: unknown; expiry: number }>();

  get<T>(key: string): T | null {
    const item = this.cache.get(key);
    if (!item) return null;

    if (Date.now() >= item.expiry) {
      this.cache.delete(key);
      return null;
    }

    return item.value as T;
  }

  set(key: string, value: unknown, ttlSeconds: number): void {
    this.cache.set(key, {
      value,
      expiry: Date.now() + ttlSeconds * 1000,
    });
  }

  del(key: string): void {
    this.cache.delete(key);
  }

  acquireLease(key: string, token: string, ttlSeconds: number): boolean {
    const item = this.cache.get(key);
    if (item && Date.now() < item.expiry) return false;
    this.set(key, token, ttlSeconds);
    return true;
  }

  releaseLease(key: string, token: string): boolean {
    if (this.get<string>(key) !== token) return false;
    this.del(key);
    return true;
  }
}

// Initialize Redis clients for caching
// Priority: REDIS_URL (standard Redis) > KV_REST_API_URL (Upstash) > in-memory fallback
let upstashRedis: UpstashRedis | null = null;
let ioRedis: Redis | null = null;
let localCache: InMemoryCache | null = null;

// Vercel withholds sensitive runtime settings from its local production build.
// A redacted URL or token cannot be used for page-data collection.
function cacheSetting(value: string | undefined): string | undefined {
  return value === "[SENSITIVE]" || value?.endsWith("://[SENSITIVE]")
    ? undefined
    : value;
}

const redisUrl = cacheSetting(process.env.REDIS_URL);
const restUrl = cacheSetting(process.env.KV_REST_API_URL);
const restToken = cacheSetting(process.env.KV_REST_API_TOKEN);
if (redisUrl) {
  // Standard Redis URL (e.g., redis://... or rediss://...)
  try {
    ioRedis = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => {
        if (times > 3) return null; // Stop retrying after 3 attempts
        return Math.min(times * 100, 3000); // Exponential backoff, max 3s
      },
      enableReadyCheck: false,
      lazyConnect: true,
    });
  } catch {
    // ioredis parses the URL in its constructor and throws on one it cannot
    // read (a stray escaped newline is enough). Thrown here, at import, that
    // fails every route that reaches this module, so the cache falls back
    // instead. The error carries the whole URL, password included, as
    // `input`: log neither the error nor the value.
    console.error(
      "REDIS_URL could not be parsed. The page cache is using its fallback.",
    );
  }
}
if (ioRedis) {
  // Handle connection errors gracefully
  ioRedis.on("error", (err) => {
    console.error("Redis connection error:", err.message);
  });
} else if (restUrl && restToken) {
  // Upstash REST API (Vercel KV)
  upstashRedis = new UpstashRedis({
    url: restUrl,
    token: restToken,
  });
} else {
  // Fallback to in-memory cache if no Redis configured
  if (process.env.NODE_ENV !== "production") {
    console.warn("⚠️  No Redis configured. Using in-memory cache fallback for development.");
    localCache = new InMemoryCache();
  }
}

const CACHE_PREFIX = "cache:about:";
const HOMEPAGE_CACHE_PREFIX = "cache:homepage:";
const TOOLTIP_CACHE_PREFIX = "tooltip:stock:";
const TOP_PAGE_CACHE_PREFIX = "cache:top:";
const DEFAULT_TTL = 300; // 5 minutes
// Event-driven caching: the underlying ASIC short data changes ~once/day, so we
// cache hard (24h ceiling) and flush these prefixes on the daily data-change
// event via /api/revalidate (see deleteCachedByPrefix + SHORTS_DATA_CACHE_PREFIXES).
// The 24h ceiling bounds staleness if a flush is ever missed.
export const HOMEPAGE_TTL = 86400; // 24h, flushed on data change
export const TOOLTIP_TTL = 86400; // 24h, flushed on data change
export const TOP_PAGE_TTL = 86400; // 24h, flushed on data change
// House-price data updates quarterly (ABS/RBA) and is NOT part of the daily
// shorts-data flush, so this key lives outside SHORTS_DATA_CACHE_PREFIXES and
// relies purely on TTL expiry — 24h is far tighter than the quarterly cadence.
export const HOUSING_TTL = 86400;
// Price-drops are derived from the residential-listing crawl, which re-ingests
// ~once/day. Cache hard (24h ceiling) and bust the cache:housing: prefix on the
// crawl-change event via /api/revalidate?flush=housing; the ceiling bounds
// staleness if a flush is ever missed.
export const PRICE_DROPS_TTL = 86400;
// Economy series update at most daily (RBA FX) and mostly monthly/quarterly;
// 6h TTL keeps regen cheap while bounding staleness well inside any cadence.
// Load-bearing beyond perf: a live-RPC failure during an ISR regen would bake
// the /economy placeholder for an hour — the KV entry is the last-good
// fallback that prevents that (same rationale as getHousingOverview).
export const ECONOMY_TTL = 21600;

// Prefixes covering all data derived from the `shorts` table — flushed together
// when a sync writes new ASIC data.
export const SHORTS_DATA_CACHE_PREFIXES = [
  HOMEPAGE_CACHE_PREFIX,
  TOP_PAGE_CACHE_PREFIX,
  TOOLTIP_CACHE_PREFIX,
] as const;

// All house-price / price-drops data lives under cache:housing: (housingOverview
// + the price-drops keys), so one prefix flushes the whole surface together on a
// housing data-change event (crawl ingest) via /api/revalidate?flush=housing.
export const HOUSING_DATA_CACHE_PREFIXES = ["cache:housing:"] as const;

// Register-of-interests data changes only when the APH crawl re-ingests (weekly
// during sitting periods). Cache hard with a 24h ceiling and bust the whole
// family on the ingest event via /api/revalidate?flush=politicians.
export const POLITICIANS_TTL = 86400;
export const POLITICIANS_DATA_CACHE_PREFIXES = ["cache:politicians:"] as const;

// Ownership data changes once a day (`shorted ownership`). Cache with a 6h
// ceiling and bust the family via /api/revalidate?flush=ownership.
export const OWNERSHIP_TTL = 21600;
export const OWNERSHIP_DATA_CACHE_PREFIXES = ["cache:ownership:"] as const;

/**
 * Cache keys for various data types
 */
export const CACHE_KEYS = {
  // --- Ownership (substantial holders, ETF and super fund holdings) ---
  // v2 added the as-at dates and counts the register reads. A v1 entry still
  // parses, with those fields empty, so it must never be read as the current
  // shape: the version lives in the key. The institutions list gained no field,
  // so its key stays where it is.
  ownershipOverview: () => `cache:ownership:overview:v3`,
  ownershipInstitutions: (kind: string, query: string, limit: number, offset: number) =>
    `cache:ownership:institutions:${kind || "all"}:${query || "-"}:${limit}:${offset}`,
  ownershipInstitution: (slug: string) => `cache:ownership:institution:v3:${slug}`,
  stockOwnership: (stockCode: string) => `cache:ownership:stock:v3:${stockCode}`,
  // The explorer's two default views, and nothing else: /ownership/notices at
  // window 30 with no filters, and /ownership/stocks sorted by disclosed voting
  // power with no filters. Every other query is a live read, so a key never
  // stands for a visitor's choice of filter. Each entry is the API's answer as
  // proto JSON, mapped again on every read (ownershipExplorer.ts), so a change to
  // the mapping needs no new version. Two changes do bump it: a change to what a
  // field means, and a mapping that starts reading a field the API did not send
  // when the entry was written. The old entry still parses, with that field
  // empty, and a deploy does not flush KV, so it is served for up to OWNERSHIP_TTL.
  ownershipNotices: () => `cache:ownership:notices:v1`,
  ownershipRegisters: () => `cache:ownership:registers:v1`,
  // The desk's default views (ownershipDesk.ts), and nothing else: the map and the
  // flows at the default window with no dates, the activity at 52 weeks, and the
  // index fund window at its two newest snapshots. A window chip, a brushed date or
  // a zoomed sector is a live read, so no key stands for a visitor's choice. Same
  // rule as the explorer's keys: the API's answer as proto JSON, mapped again on
  // every read, and a version bump only for a change of meaning.
  // v2: the map carries the index fund comparison, the flows the bands' holders (spec 14.10); a
  // v1 answer would read every fund change as n/a and every band without holders.
  ownershipDeskMap: () => `cache:ownership:desk-map:v2`,
  ownershipDeskFlows: () => `cache:ownership:desk-flows:v2`,
  ownershipDeskActivity: () => `cache:ownership:desk-activity:v2`,
  ownershipDeskFunds: () => `cache:ownership:desk-funds:v1`,
  // --- Registers of Members'/Senators' Interests ---
  parliamentOverview: () => `cache:politicians:overview`,
  politicianList: (chamber: string, state: string, party: string, query: string, limit: number, offset: number) =>
    `cache:politicians:list:${chamber || "all"}:${state || "all"}:${party || "all"}:${query || "-"}:${limit}:${offset}`,
  politicianProfile: (slug: string) => `cache:politicians:profile:${slug}`,
  stockPoliticians: (stockCode: string) => `cache:politicians:stock:${stockCode}`,
  politicianStocks: (limit: number, currentOnly: boolean) =>
    `cache:politicians:stocks:${limit}:${currentOnly ? "current" : "all"}`,
  politicianAnalytics: (topIndustries: number, currentOnly: boolean) =>
    `cache:politicians:analytics:${topIndustries}:${currentOnly ? "current" : "all"}`,
  suburbPoliticians: (salCode: string) => `cache:politicians:suburb:${salCode}`,
  statePoliticianHoldings: (state: string, limit: number) =>
    `cache:politicians:state:${state}:${limit}`,
  registerChanges: (since: string, kind: string, limit: number, offset: number) =>
    `cache:politicians:changes:${since || "all"}:${kind || "all"}:${limit}:${offset}`,
  shortInterestOverlap: (minPct: number, limit: number) =>
    `cache:politicians:short-overlap:${minPct}:${limit}`,
  // The activity explorer's rails and weekly strip (GetRegisterActivity).
  //
  // EVERY input is in the key, and every one of them CLAMPED. The window is
  // clamped because the handler rounds a request UP to the next supported window
  // (45 -> 90), so a key built from the raw request would give 45 and 90 two
  // entries for one identical response — and, worse, an entry whose key claims a
  // window the response does not have. The five filters are in the key because
  // the rpc now narrows the weekly buckets and the two filtered counts by them:
  // omitting one would serve a member's own weekly strip under the whole
  // parliament's name, or the reverse. The three rails inside the response are
  // corpus-wide either way, so a filtered entry is a superset, never a
  // contradiction.
  registerActivity: (
    windowDays: number,
    kind: string,
    slug: string,
    itemNo: number,
    party: string,
    chamber: string,
  ) =>
    `cache:politicians:activity:${windowDays}:${kind || "all"}:${slug || "all"}:${itemNo || 0}:${party || "all"}:${chamber || "all"}`,
  // The activity explorer's feed (ListRegisterChanges with the discovery
  // filters). EVERY input is in the key, including the ones the older
  // `registerChanges` key above predates — a key that omits an input serves one
  // filter's rows under another filter's name, which on this surface means
  // publishing one member's register events beside a different member's name.
  //
  // `since` is a YYYY-MM-DD DAY, not an instant: the window is a number of days
  // and the caller anchors it to a UTC midnight, so the key changes once a day
  // rather than once a request.
  registerChangeFeed: (
    since: string,
    kind: string,
    slug: string,
    itemNo: number,
    party: string,
    chamber: string,
    limit: number,
    offset: number,
  ) =>
    `cache:politicians:changes:v2:${since || "all"}:${kind || "all"}:${slug || "all"}:${itemNo || 0}:${party || "all"}:${chamber || "all"}:${limit}:${offset}`,
  // The hub explorer aggregates (GetRegisterExplorer). One entry — the rpc takes
  // no arguments — so nothing can poison it by argument drift.
  politicianExplorer: () => `cache:politicians:explorer`,
  // Default landing query for /politicians/gifts (current members, limit 50, no
  // filters). Absorbs transient API blips during ISR regen while staying under
  // POLITICIANS_DATA_CACHE_PREFIXES so /api/revalidate?flush=politicians clears it.
  politicianGiftsDefault: () => `cache:politicians:gifts:default`,
  // The hub table (ListPoliticianSummaries). EVERY input is in the key, and the
  // caller normalises/clamps them to the same bounds the backend clamps to
  // BEFORE building it: a key built from the raw request would give
  // limit=1000 and limit=200 separate entries for one identical response, and
  // "house"/"House" two entries for one query.
  politicianSummaries: (
    chamber: string,
    state: string,
    party: string,
    itemNo: number,
    query: string,
    sort: string,
    limit: number,
    offset: number,
  ) =>
    `cache:politicians:summaries:${chamber || "all"}:${state || "all"}:${party || "all"}:${itemNo || 0}:${query || "-"}:${sort}:${limit}:${offset}`,

  statistics: `${CACHE_PREFIX}statistics`,
  topStocks: (limit: number) => `${CACHE_PREFIX}top-stocks:${limit}`,
  // Homepage cache keys
  topShorts: (period: string, limit: number, offset: number) =>
    `${HOMEPAGE_CACHE_PREFIX}top-shorts:${period}:${limit}:${offset}`,
  industryTreeMap: (period: string, limit: number, viewMode: string) =>
    `${HOMEPAGE_CACHE_PREFIX}treemap:${period}:${limit}:${viewMode}`,
  industryIntelligence: (industry: string, recordLimit: number, stockCode = "") =>
    `${HOMEPAGE_CACHE_PREFIX}industry-intelligence:v1:${industry}:${recordLimit}:${stockCode}`,
  // Housing overview — TTL-only (see HOUSING_TTL); not under the shorts flush.
  housingOverview: (regionType: string) =>
    `cache:housing:overview:${regionType || "all"}`,
  // Economy series — TTL-only (see ECONOMY_TTL). Keyed on the sorted key list
  // so logically-equal requests share one entry (mirrors the backend handler's
  // normalization).
  economicSeries: (sortedKeys: string) => `cache:economy:series:${sortedKeys}`,
  // Price-drops (residential-listing derived) — TTL-hard + flushed on the crawl
  // event via HOUSING_DATA_CACHE_PREFIXES. Every parameter of the action is in
  // its key so no two argument sets can ever share (poison) an entry.
  priceDropsOverview: () => `cache:housing:drops:overview`,
  suburbPriceDrops: (stateCode: string, sort: string, limit: number) =>
    `cache:housing:drops:suburbs:${stateCode || "all"}:${sort}:${limit}`,
  agencyPriceStats: (stateCode: string, sort: string, limit: number) =>
    `cache:housing:drops:agencies:${stateCode || "all"}:${sort}:${limit}`,
  addressPriceDrops: (
    stateCode: string,
    windowDays: number,
    limit: number,
    sort: string,
  ) =>
    `cache:housing:drops:addresses:${stateCode || "all"}:${windowDays}:${limit}:${sort}`,
  // Council hub (ListCouncils / GetCouncilProfile). Under cache:housing: so the
  // crawl-event flush also refreshes the k-floored price-drop rollups they carry;
  // the 24h HOUSING_TTL bounds everything else (council facts change monthly).
  councils: (stateCode: string) => `cache:housing:councils:${stateCode}`,
  councilProfile: (stateCode: string, slug: string) =>
    `cache:housing:council:${stateCode}:${slug}`,
  // Tooltip cache keys
  tooltipData: (productCode: string) =>
    `${TOOLTIP_CACHE_PREFIX}${productCode}`,
  // Top page cache keys (SSR + client-side period changes)
  topPageData: (period: string, limit: number) =>
    `${TOP_PAGE_CACHE_PREFIX}v2:${period}:${limit}`,
} as const;

/**
 * Get cached data from Redis (standard or Upstash) or local fallback
 */
export async function getCached<T>(key: string): Promise<T | null> {
  // Standard Redis via ioredis
  if (ioRedis) {
    try {
      const value = await ioRedis.get(key);
      if (value === null) return null;
      return deserializeCacheValue<T>(value);
    } catch (error) {
      console.error(`Cache get error for key ${key}:`, error);
      return null;
    }
  }

  // Upstash Redis (auto-parses JSON)
  if (upstashRedis) {
    try {
      return await upstashRedis.get<T>(key);
    } catch (error) {
      console.error(`Cache get error for key ${key}:`, error);
      return null;
    }
  }

  // In-memory fallback
  if (localCache) {
    return localCache.get<T>(key);
  }

  return null; // No cache available
}

/**
 * Set cached data in Redis (standard or Upstash) or local fallback
 */
export async function setCached<T>(
  key: string,
  data: T,
  ttl: number = DEFAULT_TTL,
): Promise<boolean> {
  // Standard Redis via ioredis (compresses large values — see
  // serializeCacheValue).
  if (ioRedis) {
    try {
      await ioRedis.setex(key, Number(ttl), serializeCacheValue(data));
      return true;
    } catch (error) {
      console.error(`Cache set error for key ${key}:`, error);
      return false;
    }
  }

  // Upstash Redis (auto-handles JSON serialization)
  if (upstashRedis) {
    try {
      await upstashRedis.setex(key, Number(ttl), data);
      return true;
    } catch (error) {
      console.error(`Cache set error for key ${key}:`, error);
      return false;
    }
  }

  // In-memory fallback
  if (localCache) {
    localCache.set(key, data, ttl);
    return true;
  }

  return false; // No cache available
}

/** One MGET for the entire batch; a corrupt record does not discard its neighbours. */
export async function getCachedMany<T>(keys: readonly string[]): Promise<Array<T | null>> {
  if (keys.length === 0) return [];
  try {
    if (ioRedis) {
      const values = await ioRedis.mget(...keys);
      return keys.map((_key, index) => {
        const value = values[index];
        if (value == null) return null;
        try {
          return deserializeCacheValue<T>(value);
        } catch {
          return null;
        }
      });
    }
    if (upstashRedis) {
      const values = await upstashRedis.mget<unknown[]>(...keys);
      return keys.map((_key, index) => {
        const value = values[index];
        if (value == null) return null;
        // The SDK already decodes ordinary JSON. Compressed values may have
        // been written by an ioredis caller sharing the same cache.
        if (typeof value === "string" && value.startsWith(COMPRESSED_PREFIX)) {
          try {
            return deserializeCacheValue<T>(value);
          } catch {
            return null;
          }
        }
        return value as T;
      });
    }
    const fallback = localCache;
    if (fallback) return keys.map((key) => fallback.get<T>(key) ?? null);
  } catch (error) {
    console.error("Cache batch get error:", error);
  }
  return keys.map(() => null);
}

/** Pipeline SETEX writes into one round trip, checking every command's result. */
export async function setCachedMany<T>(
  entries: ReadonlyArray<{ key: string; data: T }>,
  ttl: number = DEFAULT_TTL,
): Promise<boolean> {
  if (entries.length === 0) return true;
  if (!Number.isInteger(ttl) || ttl <= 0) return false;
  try {
    // Serialize before sending any commands, so a bad value cannot start a
    // partially populated batch. Upstash keeps its existing plain-JSON format.
    const values = entries.map(({ key, data }) => ({
      key,
      value: ioRedis ? serializeCacheValue(data) : JSON.stringify(data, bigintReplacer),
    }));
    if (values.some(({ value }) => value === undefined)) return false;
    if (ioRedis) {
      const pipeline = ioRedis.pipeline();
      for (const { key, value } of values) pipeline.setex(key, ttl, value);
      const results = await pipeline.exec();
      return results !== null && results.length === entries.length &&
        results.every(([error, result]) => error === null && result === "OK");
    }
    if (upstashRedis) {
      const pipeline = upstashRedis.pipeline();
      for (const { key, value } of values) pipeline.setex(key, ttl, value);
      const results = await pipeline.exec();
      return results.length === entries.length && results.every((result) => result === "OK");
    }
    if (localCache) {
      for (const { key, data } of entries) localCache.set(key, data, ttl);
      return true;
    }
  } catch (error) {
    console.error("Cache batch set error:", error);
  }
  return false;
}

export type CacheLeaseResult = "acquired" | "busy" | "unavailable";

/** A lease is one atomic SET NX EX, with no preliminary GET. */
export async function acquireCacheLease(
  key: string,
  token: string,
  ttlSeconds: number,
): Promise<CacheLeaseResult> {
  if (!token || !Number.isInteger(ttlSeconds) || ttlSeconds <= 0) return "unavailable";
  try {
    const result = ioRedis
      ? await ioRedis.set(key, token, "EX", ttlSeconds, "NX")
      : upstashRedis
        ? await upstashRedis.set(key, token, { nx: true, ex: ttlSeconds })
        : null;
    if (ioRedis !== null || upstashRedis !== null) {
      return result === "OK" ? "acquired" : result === null ? "busy" : "unavailable";
    }
    if (localCache) return localCache.acquireLease(key, token, ttlSeconds) ? "acquired" : "busy";
  } catch (error) {
    console.error("Cache lease acquire error:", error);
  }
  return "unavailable";
}

const RELEASE_CACHE_LEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

/** Delete only our own lease; an expired owner cannot delete a replacement. */
export async function releaseCacheLease(key: string, token: string): Promise<boolean> {
  if (!token) return false;
  try {
    if (ioRedis) return (await ioRedis.eval(RELEASE_CACHE_LEASE_SCRIPT, 1, key, token)) === 1;
    if (upstashRedis) return (await upstashRedis.eval(RELEASE_CACHE_LEASE_SCRIPT, [key], [token])) === 1;
    if (localCache) return localCache.releaseLease(key, token);
  } catch (error) {
    console.error("Cache lease release error:", error);
  }
  return false;
}

/**
 * Delete cached data from Redis (standard or Upstash) or local fallback
 */
export async function deleteCached(key: string): Promise<boolean> {
  // Standard Redis via ioredis
  if (ioRedis) {
    try {
      await ioRedis.del(key);
      return true;
    } catch (error) {
      console.error(`Cache delete error for key ${key}:`, error);
      return false;
    }
  }

  // Upstash Redis
  if (upstashRedis) {
    try {
      await upstashRedis.del(key);
      return true;
    } catch (error) {
      console.error(`Cache delete error for key ${key}:`, error);
      return false;
    }
  }

  // In-memory fallback
  if (localCache) {
    localCache.del(key);
    return true;
  }

  return false;
}

/**
 * Result of a prefix flush. `deleted` counts keys we actually DEL'd; `errors`
 * carries the message of every SCAN/DEL failure encountered.
 *
 * The pair exists because the two outcomes used to be indistinguishable: on
 * 2026-08-21 Upstash hit its 500k-command monthly cap and began REJECTING
 * writes and DELs while still serving reads, so every flush failed, was
 * swallowed, and reported `0` — the same value a clean "nothing to delete"
 * flush returns. /api/revalidate kept answering `revalidated: true` for days
 * while the page cache was frozen read-only. A flush that could not run must
 * say so out loud.
 */
export interface PrefixFlushResult {
  deleted: number;
  errors: string[];
  /**
   * SCAN round-trips this flush issued, plus one DEL per non-empty batch. On
   * Upstash each is a billed command, so this IS the flush's cost.
   *
   * It is also the only handle we have on keyspace size from the client: MATCH
   * filters server-side, so non-matching keys are never returned and cannot be
   * counted directly. Total keys is roughly `scanIterations * SCAN_COUNT`, and
   * that estimate is loose because COUNT is a hint, not a guarantee.
   */
  scanIterations: number;
}

// SCAN work-per-call hint. Raising it cuts round-trips (and therefore billed
// Upstash commands) at the cost of a larger reply per call.
const SCAN_COUNT = 200;

function flushErrorMessage(prefix: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  return `${prefix}: ${detail}`;
}

/**
 * Delete all cached keys matching a prefix (event-driven invalidation).
 *
 * Never throws — a partially-completed flush still reports the keys it did
 * delete — but errors are RETURNED rather than swallowed so callers can tell a
 * failed flush from an empty one.
 *
 * COST MODEL — this is O(total keyspace), not O(matching keys). Redis `COUNT`
 * is a hint for how much work to do per call and `MATCH` filters *after*
 * retrieval, so the number of SCAN round-trips is roughly
 * `total_keys / COUNT` no matter how few keys carry the prefix. On Upstash
 * every one of those round-trips is a billed command.
 *
 * That matters because the account has a hard monthly command cap, and on
 * 2026-08-27 a `flush=housing` was refused with
 * `ERR max requests limit exceeded. Limit: 500000, Usage: 500000` — the same
 * failure mode as the 2026-08-21 incident (writes rejected, reads still served,
 * so a frozen cache looks healthy).
 *
 * `scanIterations` is reported so the cost of one flush stops being a guess.
 * It is part of the RESULT rather than a log line so /api/revalidate can put it
 * in the response body, where the operator running the post-deploy sweep sees
 * it without needing Upstash console access — which is exactly what was missing
 * when this was hit.
 */
export async function deleteCachedByPrefix(
  prefix: string,
): Promise<PrefixFlushResult> {
  // Standard Redis via ioredis — SCAN + DEL in batches
  if (ioRedis) {
    let deleted = 0;
    let scanIterations = 0;
    try {
      let cursor = "0";
      do {
        const [next, keys] = await ioRedis.scan(
          cursor,
          "MATCH",
          `${prefix}*`,
          "COUNT",
          SCAN_COUNT,
        );
        scanIterations += 1;
        cursor = next;
        if (keys.length > 0) {
          await ioRedis.del(...keys);
          deleted += keys.length;
        }
      } while (cursor !== "0");
      return { deleted, errors: [], scanIterations };
    } catch (error) {
      console.error(`Cache prefix-delete error for ${prefix}:`, error);
      return {
        deleted,
        errors: [flushErrorMessage(prefix, error)],
        scanIterations,
      };
    }
  }

  // Upstash REST API — SCAN + DEL
  if (upstashRedis) {
    let deleted = 0;
    let scanIterations = 0;
    try {
      let cursor = 0;
      do {
        const [next, keys] = await upstashRedis.scan(cursor, {
          match: `${prefix}*`,
          count: SCAN_COUNT,
        });
        scanIterations += 1;
        cursor = Number(next);
        if (keys.length > 0) {
          await upstashRedis.del(...keys);
          deleted += keys.length;
        }
      } while (cursor !== 0);
      return { deleted, errors: [], scanIterations };
    } catch (error) {
      console.error(`Cache prefix-delete error for ${prefix}:`, error);
      return {
        deleted,
        errors: [flushErrorMessage(prefix, error)],
        scanIterations,
      };
    }
  }

  // In-memory fallback (dev) has no prefix iteration; dev doesn't need flushing.
  return { deleted: 0, errors: [], scanIterations: 0 };
}

/**
 * Check if cache is available
 */
export function isCacheAvailable(): boolean {
  return ioRedis !== null || upstashRedis !== null || localCache !== null;
}

/**
 * Get or set cached data with fallback function
 * This is a convenience function that checks cache first, then calls the fallback if cache miss
 */
export async function getOrSetCached<T>(
  key: string,
  fallback: () => Promise<T>,
  ttl: number = DEFAULT_TTL,
): Promise<T> {
  // Try to get from cache first
  const cached = await getCached<T>(key);
  if (cached !== null) {
    return cached;
  }

  // Cache miss - fetch data
  const data = await fallback();

  // Store in cache (don't await - fire and forget for performance)
  setCached(key, data, ttl).catch((error) => {
    console.error(`Failed to cache data for key ${key}:`, error);
  });

  return data;
}
