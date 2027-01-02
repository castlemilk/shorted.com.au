"use strict";

/**
 * Shared L1 (FileSystemCache / memory) + L2 (Redis) Next.js incremental cache
 * handler for multi-replica standalone deployments (DeepHost on Omega VKE).
 *
 * Design invariants:
 * - Inert on Vercel (`process.env.VERCEL === "1"`) and when `REDIS_URL` is
 *   absent or redacted (`[SENSITIVE]`) — delegates cleanly to Next's built-in
 *   `FileSystemCache`.
 * - Compresses ISR page entries (`APP_PAGE`, `PAGES`) with gzip (~8:1 ratio)
 *   and caps each Redis entry at 512 KiB compressed with a 2h TTL; on the first
 *   write from a new `BUILD_ID`, lazily caps superseded build keys to a 120s
 *   drain TTL via non-blocking `SCAN` so rapid multi-deploy days stay bounded
 *   on `noeviction` instances without disrupting rolling-update pods.
 * - Scopes all keys to the active Next.js `BUILD_ID` so deploys never read
 *   stale HTML/RSC payloads from an older build.
 * - Never writes empty ISR shells (`data-isr-shell="empty"`) into Redis.
 * - Broadcasts `revalidateTag` timestamps via a Redis hash (`tags`) with a
 *   5s in-process refresh cache so L1 hits add 0ms Redis RTT while cross-pod
 *   invalidations propagate within <=5s.
 * - 100% fail-open: any Redis error or 600ms timeout falls back to L1 silently.
 */

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const FileSystemCacheModule = require("next/dist/server/lib/incremental-cache/file-system-cache");
const FileSystemCache = FileSystemCacheModule.default || FileSystemCacheModule;

const NEXT_CACHE_TAGS_HEADER = "x-next-cache-tags";
const REDIS_TTL_SECONDS = 7_200; // 2 hours
const SUPERSEDED_BUILD_TTL_SECONDS = 120; // 2m drain window for old builds
const TAGS_TTL_SECONDS = 86_400; // 24 hours
const TAGS_REFRESH_MS = 5_000;
const MAX_COMPRESSED_BYTES = 512 * 1024; // 512 KiB compressed
const REDIS_COMMAND_TIMEOUT_MS = 600;
const REDIS_CONNECT_TIMEOUT_MS = 2_000;
const WARN_THROTTLE_MS = 60_000;
const MAX_PRUNE_SCAN_STEPS = 10;
const EMPTY_SHELL_RE = /data-isr-shell="empty"|Ownership data is not available yet/i;
const CACHEABLE_KINDS = new Set(["APP_PAGE", "PAGES"]);

let sharedRedisClient = null;
let sharedRedisInitAttempted = false;
let lastWarnAt = 0;
const prunedBuilds = new Set();

function warnThrottled(message) {
  const now = Date.now();
  if (now - lastWarnAt < WARN_THROTTLE_MS) return;
  lastWarnAt = now;
  console.warn(`[redis-cache-handler] ${message}`);
}

function resolveRedisUrl(env = process.env) {
  if (env.VERCEL === "1" || env.DISABLE_REDIS_CACHE_HANDLER === "1") return null;
  const raw = typeof env.REDIS_URL === "string" ? env.REDIS_URL.trim() : "";
  if (!raw || raw === "[SENSITIVE]" || raw.endsWith("://[SENSITIVE]")) return null;
  return raw;
}

function getSharedRedisClient(env = process.env) {
  if (sharedRedisInitAttempted) return sharedRedisClient;
  sharedRedisInitAttempted = true;
  const url = resolveRedisUrl(env);
  if (!url) return null;
  try {
    const Redis = require("ioredis");
    const client = new Redis(url, {
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      enableReadyCheck: false,
      lazyConnect: true,
      retryStrategy(times) {
        if (times > 5) return 30_000;
        return Math.min(times * 250, 3_000);
      },
    });
    client.on("error", (err) => {
      // Never log the URL or credentials — message only.
      warnThrottled(`Redis error: ${err?.message || "connection error"}`);
    });
    client.connect().catch((err) => {
      warnThrottled(`Redis initial connect failed: ${err?.message || "connect error"}`);
    });
    sharedRedisClient = client;
  } catch (err) {
    warnThrottled(`Redis disabled: ${err?.message || "init failed"}`);
    sharedRedisClient = null;
  }
  return sharedRedisClient;
}

function readBuildId(serverDistDir, env = process.env) {
  if (serverDistDir) {
    try {
      const id = fs.readFileSync(path.join(serverDistDir, "..", "BUILD_ID"), "utf8").trim();
      if (id) return id.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 48);
    } catch {
      // Fall through to env fallback.
    }
  }
  const sha = typeof env.SHORTED_RELEASE_SHA === "string" ? env.SHORTED_RELEASE_SHA.trim() : "";
  if (sha) return sha.slice(0, 12);
  return "dev";
}

function serializeValue(value) {
  if (Buffer.isBuffer(value)) {
    return { __b64: value.toString("base64") };
  }
  if (value instanceof Uint8Array) {
    return { __b64: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("base64") };
  }
  if (value instanceof Map) {
    const entries = [];
    for (const [k, v] of value.entries()) {
      entries.push([k, serializeValue(v)]);
    }
    return { __map: entries };
  }
  if (Array.isArray(value)) {
    return value.map(serializeValue);
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = serializeValue(v);
    }
    return out;
  }
  return value;
}

function deserializeValue(value) {
  if (Array.isArray(value)) {
    return value.map(deserializeValue);
  }
  if (value && typeof value === "object") {
    if (typeof value.__b64 === "string" && Object.keys(value).length === 1) {
      return Buffer.from(value.__b64, "base64");
    }
    if (Array.isArray(value.__map) && Object.keys(value).length === 1) {
      const map = new Map();
      for (const [k, v] of value.__map) {
        map.set(k, deserializeValue(v));
      }
      return map;
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = deserializeValue(v);
    }
    return out;
  }
  return value;
}

function encodeEntry(entry) {
  const json = JSON.stringify(serializeValue(entry));
  return zlib.gzipSync(Buffer.from(json, "utf8"), { level: 6 });
}

function decodeEntry(buf) {
  const json = zlib.gunzipSync(buf).toString("utf8");
  return deserializeValue(JSON.parse(json));
}

function isEmptyShellData(data) {
  return Boolean(data && typeof data.html === "string" && EMPTY_SHELL_RE.test(data.html));
}

function extractEntryTags(value) {
  const raw = value?.headers?.[NEXT_CACHE_TAGS_HEADER];
  if (typeof raw !== "string" || raw.trim() === "") return [];
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

function isInvalidatedByTags(tags, lastModified, tagMap) {
  if (!tags.length || !tagMap || tagMap.size === 0) return false;
  const ts = typeof lastModified === "number" ? lastModified : 0;
  for (const tag of tags) {
    const invalidatedAt = tagMap.get(tag);
    if (typeof invalidatedAt === "number" && invalidatedAt > ts) {
      return true;
    }
  }
  return false;
}

async function pruneSupersededBuildKeys(redis, activeBuildId, maxScanSteps = MAX_PRUNE_SCAN_STEPS) {
  if (
    !redis ||
    typeof redis.scan !== "function" ||
    typeof redis.expire !== "function" ||
    !activeBuildId ||
    activeBuildId === "dev"
  ) {
    return 0;
  }
  const activePrefix = `next-isr:v1:${activeBuildId}:`;
  let cursor = "0";
  let steps = 0;
  let expired = 0;
  try {
    do {
      const res = await redis.scan(cursor, "MATCH", "next-isr:v1:*", "COUNT", 100);
      if (!Array.isArray(res) || res.length < 2) break;
      cursor = String(res[0]);
      const keys = Array.isArray(res[1]) ? res[1] : [];
      for (const key of keys) {
        if (typeof key !== "string" || key.startsWith(activePrefix)) continue;
        await redis.expire(key, SUPERSEDED_BUILD_TTL_SECONDS);
        expired += 1;
      }
      steps += 1;
    } while (cursor !== "0" && steps < maxScanSteps);
  } catch (err) {
    warnThrottled(`Redis old-build prune failed: ${err?.message || "error"}`);
  }
  return expired;
}

class RedisIncrementalCacheHandler {
  constructor(ctx = {}, deps = {}) {
    this.local = deps.localCache || new FileSystemCache(ctx);
    this.redis = deps.redis !== undefined ? deps.redis : getSharedRedisClient();
    this.buildId = deps.buildId || readBuildId(ctx.serverDistDir);
    this.keyPrefix = `next-isr:v1:${this.buildId}`;
    this.tagsKey = `${this.keyPrefix}:tags`;
    this.tagMap = new Map();
    this.tagsFetchedAt = 0;
    this.tagsRefreshing = null;
    this.now = deps.now || (() => Date.now());
  }

  entryKey(key) {
    return `${this.keyPrefix}:entry:${key}`;
  }

  isRedisReady() {
    if (!this.redis) return false;
    // Allow mock clients without a status property in unit tests; real ioredis
    // clients report "ready" once connected.
    return !this.redis.status || this.redis.status === "ready";
  }

  maybeRefreshTags() {
    if (!this.isRedisReady()) return;
    const now = this.now();
    if (now - this.tagsFetchedAt < TAGS_REFRESH_MS || this.tagsRefreshing) return;
    this.tagsRefreshing = this.redis
      .hgetall(this.tagsKey)
      .then((raw) => {
        if (raw && typeof raw === "object") {
          const next = new Map();
          for (const [tag, ts] of Object.entries(raw)) {
            const parsed = Number(ts);
            if (Number.isFinite(parsed)) next.set(tag, parsed);
          }
          this.tagMap = next;
        }
        this.tagsFetchedAt = this.now();
      })
      .catch((err) => {
        warnThrottled(`Redis tag refresh failed: ${err?.message || "error"}`);
      })
      .finally(() => {
        this.tagsRefreshing = null;
      });
  }

  async get(key, ctx = {}) {
    this.maybeRefreshTags();

    // 1. Fast path: L1 in-process memory / local /tmp/next-cache (<1ms)
    const localHit = await this.local.get(key, ctx);
    if (localHit) {
      const tags = extractEntryTags(localHit.value);
      if (!isInvalidatedByTags(tags, localHit.lastModified, this.tagMap)) {
        return localHit;
      }
      // Cross-pod tag invalidation marked this local entry stale.
      return null;
    }

    // 2. Shared Redis L2 read-through for ISR page kinds only (~2ms in SYD)
    const kind = ctx?.kind;
    if (!CACHEABLE_KINDS.has(kind) || !this.isRedisReady()) {
      return null;
    }

    try {
      const rawBuf = await this.redis.getBuffer(this.entryKey(key));
      if (!rawBuf || rawBuf.length === 0) return null;

      const parsed = decodeEntry(rawBuf);
      if (!parsed || !parsed.value || !CACHEABLE_KINDS.has(parsed.value.kind)) {
        return null;
      }
      if (isEmptyShellData(parsed.value)) return null;

      const tags = extractEntryTags(parsed.value);
      if (isInvalidatedByTags(tags, parsed.lastModified, this.tagMap)) {
        return null;
      }

      // Backfill L1 asynchronously so subsequent hits on this pod take <1ms.
      Promise.resolve(this.local.set(key, parsed.value, ctx)).catch(() => {});
      return parsed;
    } catch (err) {
      warnThrottled(`Redis L2 get failed for ${key}: ${err?.message || "error"}`);
      return null;
    }
  }

  async set(key, data, ctx = {}) {
    await this.local.set(key, data, ctx);

    if (!data || !CACHEABLE_KINDS.has(data.kind) || !this.isRedisReady()) {
      return;
    }
    if (isEmptyShellData(data)) {
      return;
    }

    try {
      const compressed = encodeEntry({
        value: data,
        lastModified: this.now(),
      });
      if (compressed.byteLength > MAX_COMPRESSED_BYTES) {
        return;
      }
      await this.redis.set(this.entryKey(key), compressed, "EX", REDIS_TTL_SECONDS);
      if (!prunedBuilds.has(this.buildId)) {
        prunedBuilds.add(this.buildId);
        void pruneSupersededBuildKeys(this.redis, this.buildId);
      }
    } catch (err) {
      warnThrottled(`Redis L2 set failed for ${key}: ${err?.message || "error"}`);
    }
  }

  async revalidateTag(tags) {
    await this.local.revalidateTag(tags);

    const list = (typeof tags === "string" ? [tags] : Array.isArray(tags) ? tags : []).filter(Boolean);
    if (list.length === 0) return;

    const now = this.now();
    for (const tag of list) {
      this.tagMap.set(tag, now);
    }

    if (!this.isRedisReady()) return;
    try {
      const fields = {};
      for (const tag of list) fields[tag] = String(now);
      await this.redis.hset(this.tagsKey, fields);
      await this.redis.expire(this.tagsKey, TAGS_TTL_SECONDS);
    } catch (err) {
      warnThrottled(`Redis revalidateTag failed: ${err?.message || "error"}`);
    }
  }

  resetRequestCache() {
    if (typeof this.local.resetRequestCache === "function") {
      this.local.resetRequestCache();
    }
  }
}

module.exports = RedisIncrementalCacheHandler;
module.exports.default = RedisIncrementalCacheHandler;
module.exports.encodeEntry = encodeEntry;
module.exports.decodeEntry = decodeEntry;
module.exports.isEmptyShellData = isEmptyShellData;
module.exports.resolveRedisUrl = resolveRedisUrl;
module.exports.pruneSupersededBuildKeys = pruneSupersededBuildKeys;
module.exports.MAX_COMPRESSED_BYTES = MAX_COMPRESSED_BYTES;
module.exports.REDIS_TTL_SECONDS = REDIS_TTL_SECONDS;
module.exports.SUPERSEDED_BUILD_TTL_SECONDS = SUPERSEDED_BUILD_TTL_SECONDS;
