/**
 * @jest-environment node
 */
import crypto from "node:crypto";

// Load the CJS handler directly to verify exact runtime behavior.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const RedisIncrementalCacheHandler = require("../../../../cache-handler.cjs");
const {
  encodeEntry,
  decodeEntry,
  isEmptyShellData,
  resolveRedisUrl,
  pruneSupersededBuildKeys,
  REDIS_TTL_SECONDS,
  SUPERSEDED_BUILD_TTL_SECONDS,
} = RedisIncrementalCacheHandler;

interface FakeLocalEntry {
  value: unknown;
  lastModified: number;
}

function createFakeLocalCache() {
  const store = new Map<string, FakeLocalEntry>();
  const revalidated: string[] = [];
  return {
    store,
    revalidated,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, data: unknown) {
      store.set(key, { value: data, lastModified: Date.now() });
    },
    async revalidateTag(tags: string | string[]) {
      const list = typeof tags === "string" ? [tags] : tags;
      revalidated.push(...list);
    },
    resetRequestCache() {},
  };
}

function createFakeRedis() {
  const strings = new Map<string, { buf: Buffer; ttl: number }>();
  const hashes = new Map<string, Record<string, string>>();
  const expires = new Map<string, number>();
  return {
    status: "ready",
    strings,
    hashes,
    expires,
    async getBuffer(key: string) {
      return strings.get(key)?.buf ?? null;
    },
    async set(key: string, value: Buffer, _ex: string, ttl: number) {
      strings.set(key, { buf: Buffer.from(value), ttl });
      return "OK";
    },
    async hgetall(key: string) {
      return { ...(hashes.get(key) ?? {}) };
    },
    async hset(key: string, fields: Record<string, string>) {
      const cur = hashes.get(key) ?? {};
      hashes.set(key, { ...cur, ...fields });
      return Object.keys(fields).length;
    },
    async expire(key: string, ttl: number) {
      expires.set(key, ttl);
      return 1;
    },
  };
}

describe("RedisIncrementalCacheHandler", () => {
  it("resolves REDIS_URL only on non-Vercel runtimes with non-redacted URLs", () => {
    expect(resolveRedisUrl({ REDIS_URL: "redis://host:6379" })).toBe("redis://host:6379");
    expect(resolveRedisUrl({ VERCEL: "1", REDIS_URL: "redis://host:6379" })).toBeNull();
    expect(resolveRedisUrl({ DISABLE_REDIS_CACHE_HANDLER: "1", REDIS_URL: "redis://host:6379" })).toBeNull();
    expect(resolveRedisUrl({ REDIS_URL: "[SENSITIVE]" })).toBeNull();
    expect(resolveRedisUrl({ REDIS_URL: "redis://[SENSITIVE]" })).toBeNull();
    expect(resolveRedisUrl({})).toBeNull();
  });

  it("losslessly round-trips APP_PAGE entries with Buffer rscData and Map<string, Buffer> segmentData", () => {
    const segMap = new Map<string, Buffer>([
      ["/_tree", Buffer.from("segment-tree-bytes")],
      ["/shorts/BHP", Buffer.from("bhp-segment")],
    ]);
    const original = {
      lastModified: 1798790000000,
      value: {
        kind: "APP_PAGE",
        html: "<!doctype html><html><body>BHP short interest 1.2%</body></html>",
        rscData: Buffer.from("0:[\"$\",\"div\",null,{}]\n"),
        postponed: undefined,
        headers: {
          "x-next-cache-tags": "shorts-data,stock-BHP",
          "cache-control": "s-maxage=3600",
        },
        status: 200,
        segmentData: segMap,
      },
    };

    const compressed = encodeEntry(original);
    expect(Buffer.isBuffer(compressed)).toBe(true);
    const decoded = decodeEntry(compressed);

    expect(decoded.lastModified).toBe(original.lastModified);
    expect(decoded.value.html).toBe(original.value.html);
    expect(Buffer.isBuffer(decoded.value.rscData)).toBe(true);
    expect(decoded.value.rscData.toString("utf8")).toBe(original.value.rscData.toString("utf8"));
    expect(decoded.value.segmentData instanceof Map).toBe(true);
    expect(decoded.value.segmentData.get("/_tree").toString("utf8")).toBe("segment-tree-bytes");
    expect(decoded.value.segmentData.get("/shorts/BHP").toString("utf8")).toBe("bhp-segment");
  });

  it("shares APP_PAGE entries across pods via Redis L2 and backfills pod B L1", async () => {
    const redis = createFakeRedis();
    let clock = 1_700_000_000_000;
    const localA = createFakeLocalCache();
    const localB = createFakeLocalCache();

    const podA = new RedisIncrementalCacheHandler({}, { localCache: localA, redis, buildId: "build-abc", now: () => clock });
    const podB = new RedisIncrementalCacheHandler({}, { localCache: localB, redis, buildId: "build-abc", now: () => clock });

    const pageData = {
      kind: "APP_PAGE",
      html: "<!doctype html><html><body>Populated BHP page</body></html>",
      rscData: Buffer.from("rsc-payload"),
      headers: { "x-next-cache-tags": "shorts-data" },
      status: 200,
    };

    await podA.set("/shorts/BHP", pageData, { kind: "APP_PAGE" });
    expect(redis.strings.has("next-isr:v1:build-abc:entry:/shorts/BHP")).toBe(true);

    // Pod B has an empty L1 -> hits Redis L2 and backfills L1
    expect(localB.store.has("/shorts/BHP")).toBe(false);
    const hitB = await podB.get("/shorts/BHP", { kind: "APP_PAGE" });
    expect(hitB).not.toBeNull();
    expect(hitB.value.html).toBe(pageData.html);
    expect(hitB.value.rscData.toString("utf8")).toBe("rsc-payload");
    // Flush microtask for async L1 backfill
    await new Promise((r) => setTimeout(r, 0));
    expect(localB.store.has("/shorts/BHP")).toBe(true);
  });

  it("propagates revalidateTag invalidations across pods", async () => {
    const redis = createFakeRedis();
    let clock = 1_700_000_000_000;
    const localA = createFakeLocalCache();
    const localB = createFakeLocalCache();

    const podA = new RedisIncrementalCacheHandler({}, { localCache: localA, redis, buildId: "build-abc", now: () => clock });
    const podB = new RedisIncrementalCacheHandler({}, { localCache: localB, redis, buildId: "build-abc", now: () => clock });

    const pageData = {
      kind: "APP_PAGE",
      html: "<!doctype html><html><body>Fresh data</body></html>",
      headers: { "x-next-cache-tags": "shorts-data,homepage" },
      status: 200,
    };
    await podA.set("/", pageData, { kind: "APP_PAGE" });
    // Seed podB L1 directly with the earlier timestamp
    localB.store.set("/", { value: pageData, lastModified: clock });

    // 10s later, podA revalidates "shorts-data"
    clock += 10_000;
    await podA.revalidateTag("shorts-data");
    expect(redis.hashes.get("next-isr:v1:build-abc:tags")?.["shorts-data"]).toBe(String(clock));

    // Pod B triggers background tag refresh, then rejects the stale L1 entry
    await podB.get("/", { kind: "APP_PAGE" });
    await new Promise((r) => setTimeout(r, 0));
    const afterRefresh = await podB.get("/", { kind: "APP_PAGE" });
    expect(afterRefresh).toBeNull();
  });

  it("never writes empty ISR shells or incompressible >512 KiB payloads to Redis L2", async () => {
    const redis = createFakeRedis();
    const local = createFakeLocalCache();
    const handler = new RedisIncrementalCacheHandler({}, { localCache: local, redis, buildId: "build-abc" });

    expect(isEmptyShellData({ html: '<main data-isr-shell="empty"></main>' })).toBe(true);
    await handler.set("/ownership", {
      kind: "APP_PAGE",
      html: '<html><main data-isr-shell="empty"></main></html>',
      status: 200,
    }, { kind: "APP_PAGE" });
    expect(redis.strings.size).toBe(0);

    // Random bytes don't compress -> exceeds 512 KiB compressed cap
    const incompressible = crypto.randomBytes(600 * 1024).toString("base64");
    await handler.set("/huge", {
      kind: "APP_PAGE",
      html: `<html>${incompressible}</html>`,
      status: 200,
    }, { kind: "APP_PAGE" });
    expect(redis.strings.size).toBe(0);
    // Still stored locally in L1
    expect(local.store.has("/huge")).toBe(true);
  });

  it("fails open cleanly to local L1 when Redis throws errors", async () => {
    const local = createFakeLocalCache();
    const brokenRedis = {
      status: "ready",
      async getBuffer() {
        throw new Error("Command timed out");
      },
      async set() {
        throw new Error("OOM command not allowed when used memory > maxmemory");
      },
      async hgetall() {
        throw new Error("Connection closed");
      },
      async hset() {
        throw new Error("OOM");
      },
      async expire() {
        throw new Error("OOM");
      },
    };
    const handler = new RedisIncrementalCacheHandler({}, { localCache: local, redis: brokenRedis, buildId: "build-abc" });
    const data = { kind: "APP_PAGE", html: "<html>ok</html>", status: 200 };

    await expect(handler.set("/reports", data, { kind: "APP_PAGE" })).resolves.toBeUndefined();
    const hit = await handler.get("/reports", { kind: "APP_PAGE" });
    expect(hit?.value).toEqual(data);
    await expect(handler.revalidateTag("reports")).resolves.toBeUndefined();
  });

  it("caps superseded build keys to a 120s drain TTL without touching active build keys", async () => {
    const expired = new Map<string, number>();
    const allKeys = [
      "next-isr:v1:old-build-1:entry:/ownership",
      "next-isr:v1:old-build-1:tags",
      "next-isr:v1:new-build-2:entry:/ownership",
      "next-isr:v1:new-build-2:tags",
      "next-isr:v1:old-build-0:entry:/",
    ];
    let scanCalls = 0;
    const fakeRedis = {
      status: "ready",
      async scan(cursor: string) {
        scanCalls += 1;
        if (cursor === "0") return ["42", allKeys.slice(0, 3)];
        return ["0", allKeys.slice(3)];
      },
      async expire(key: string, ttl: number) {
        expired.set(key, ttl);
        return 1;
      },
    };

    const count = await pruneSupersededBuildKeys(fakeRedis, "new-build-2");
    expect(scanCalls).toBe(2);
    expect(count).toBe(3);
    expect(REDIS_TTL_SECONDS).toBe(7200);
    expect(expired.get("next-isr:v1:old-build-1:entry:/ownership")).toBe(SUPERSEDED_BUILD_TTL_SECONDS);
    expect(expired.get("next-isr:v1:old-build-1:tags")).toBe(SUPERSEDED_BUILD_TTL_SECONDS);
    expect(expired.get("next-isr:v1:old-build-0:entry:/")).toBe(SUPERSEDED_BUILD_TTL_SECONDS);
    expect(expired.has("next-isr:v1:new-build-2:entry:/ownership")).toBe(false);
    expect(expired.has("next-isr:v1:new-build-2:tags")).toBe(false);

    // Never prunes when buildId is "dev"
    expect(await pruneSupersededBuildKeys(fakeRedis, "dev")).toBe(0);
  });
});
