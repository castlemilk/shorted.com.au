import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { create, fromJson, toJson, type JsonValue } from "@bufbuild/protobuf";
import { GetCouncilProfileResponseSchema, ListCouncilsResponseSchema, type GetCouncilProfileResponse, type ListCouncilsResponse, GetDropIndexSeriesResponseSchema, GetHousingOverviewResponseSchema, GetPriceDropsOverviewResponseSchema, GetSuburbProfileResponseSchema, ListSuburbPriceDropsResponseSchema, type GetHousingOverviewResponse, type ListStateSuburbsResponse, type GetSuburbProfileResponse, type ListSuburbPriceDropsResponse, type GetPriceDropsOverviewResponse, type ListAgencyPriceStatsResponse, type ListAddressPriceDropsResponse, type GetDropIndexSeriesResponse } from "~/gen/shorts/v1alpha1/housing_pb";
import { HousingService } from "~/gen/shorts/v1alpha1/housing_pb";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import {
  SERVER_SHORTS_API_URL,
  serverFetchOutsideNextCache,
  skipForBuild,
} from "./config";
import {
  CACHE_KEYS,
  HOUSING_TTL,
  PRICE_DROPS_TTL,
  getCached,
  setCached,
} from "@/lib/kv-cache";
import { withRetryAndNotFound, withRetryAndThrowNotFound } from "./withRetry";
import { suburbSlug } from "@/lib/housing/states";

// These server reads are cached by static ISR, the state index's unstable_cache,
// and (for populated anonymous aggregates) KV. Keep Connect's Uint8Array POST
// bodies out of Next's fetch cache. Next 14 could not key them (its key
// generator mistakes .keys() for FormData and calls .getAll(), logging an error
// on every render); Next 15 keys them and would store the response, so an empty
// render would outlive its request. `no-store` is not a substitute: it opts a
// static render into dynamic usage and can 500. Use the unpatched fetch path
// while retaining the SSR identity and abort signal. Flag-gated address/agency reads still consult the backend on
// each render; do not add a shared result cache to those reads.
function createHousingClient() {
  const transport = createConnectTransport({
    fetch: serverFetchOutsideNextCache,
    baseUrl: SERVER_SHORTS_API_URL,
  });
  return createClient(HousingService, transport);
}

/** Latest house-price headline metrics per region (optionally filtered by type). */
export const getHousingOverview = cache(
  withRetryAndNotFound(
    async (
      regionType: string = "", // eslint-disable-line @typescript-eslint/no-inferrable-types
    ): Promise<GetHousingOverviewResponse | undefined> => {
      // Build phase: skip the live fetch so the now-static /housing route
      // prerenders its (transient) empty state under SKIP_STATIC_GENERATION
      // instead of hitting the API — ISR fills it on first request. The page
      // already handles undefined (`overview?.metrics ?? []`).
      if (skipForBuild()) return undefined;

      // KV cache (Upstash, TTL-only): flips the still-dynamic /housing/calculators
      // (and /housing ISR regen) from a full Cloud Run RPC to a ~5-30ms cache
      // GET. Cache the JSON projection — Upstash's JSON.stringify throws on the
      // proto's int64 asOf field — and fromJson-rehydrate on read so consumers
      // that read `asOf.seconds` (BigInt) keep working (protobuf-es toJson trap).
      const cacheKey = CACHE_KEYS.housingOverview(regionType);
      const cached = await getCached<JsonValue>(cacheKey);
      if (cached != null) {
        try {
          return fromJson(GetHousingOverviewResponseSchema, cached);
        } catch {
          // Deserialize mismatch (schema drift / bad entry) — fall through to a
          // live fetch rather than surfacing a broken page.
        }
      }

      const client = createHousingClient();
      const resp = await client.getHousingOverview({ regionType });
      // Never cache an EMPTY response. A transient empty (e.g. the backend
      // mid-redeploy, or an MV refresh window) would otherwise pin /housing to
      // its empty state for the full HOUSING_TTL (24h) with no flush path —
      // exactly the outage this guards against. Only cache real metrics.
      if (resp.metrics.length > 0) {
        try {
          void setCached(
            cacheKey,
            toJson(GetHousingOverviewResponseSchema, resp),
            HOUSING_TTL,
          );
        } catch {
          // Serialization/caching must never break the request.
        }
      }
      return resp;
    },
  ),
);

/** Every suburb in a state with price + headline demographics. */
export const listStateSuburbs = cache(
  withRetryAndNotFound(
    async (stateCode: string, query: string = "", limit: number = 5000): Promise<ListStateSuburbsResponse> => { // eslint-disable-line @typescript-eslint/no-inferrable-types
      const client = createHousingClient();
      return client.listStateSuburbs({ stateCode, query, limit });
    },
  ),
);

/**
 * The whole state, for getHousingStateIndex's persistent result cache.
 * Uses the same unpatched transport as the other housing reads. Keep this
 * separate from React.cache so the result-cache caller owns deduplication.
 * At 3.65 MB for NSW the response also exceeds Next's fetch-cache entry limit.
 */
export const listStateSuburbsOutsideNextCache = withRetryAndNotFound(
  async (stateCode: string, limit: number = 5000): Promise<ListStateSuburbsResponse | undefined> => { // eslint-disable-line @typescript-eslint/no-inferrable-types
    return createHousingClient().listStateSuburbs({
      stateCode,
      query: "",
      limit,
    });
  },
);

const SUBURB_PROFILE_CACHE_SECONDS = 604800; // 7d; busted on tag=housing (official refresh + takedown)

class TransientSuburbProfileError extends Error {
  constructor() {
    super("Transient suburb profile failure");
    this.name = "TransientSuburbProfileError";
  }
}

const fetchSuburbProfileDirect = withRetryAndThrowNotFound(
  async (salCode: string): Promise<GetSuburbProfileResponse> => {
    const client = createHousingClient();
    return client.getSuburbProfile({ salCode });
  },
);

function isMissingIncrementalCacheError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.toLowerCase().includes("incrementalcache missing")
  );
}

/** Full per-suburb profile by ABS SAL code, cached in Next Data Cache under tag=housing. */
export const getSuburbProfile = cache(
  async (salCode: string): Promise<GetSuburbProfileResponse | undefined> => {
    try {
      const cachedJson = await unstable_cache(
        async (): Promise<JsonValue> => {
          const resp = await fetchSuburbProfileDirect(salCode);
          if (!resp?.summary) {
            throw new TransientSuburbProfileError();
          }
          return toJson(GetSuburbProfileResponseSchema, resp);
        },
        ["housing-suburb-profile", "v1", salCode],
        { revalidate: SUBURB_PROFILE_CACHE_SECONDS, tags: ["housing"] },
      )();
      return fromJson(GetSuburbProfileResponseSchema, cachedJson);
    } catch (error) {
      if (error instanceof TransientSuburbProfileError) {
        return undefined;
      }
      if (isMissingIncrementalCacheError(error)) {
        return fetchSuburbProfileDirect(salCode);
      }
      throw error;
    }
  },
);

// The /price-drops board is static ISR (data changes ~once/day after the crawl).
// Its anonymous aggregate actions get the same treatment as getHousingOverview:
// skipForBuild() during the prerender, an Upstash KV layer keyed under
// cache:housing:drops: (busted on the crawl event via
// /api/revalidate?flush=housing). The transport stays outside Next's fetch cache;
// the page's revalidate controls ISR. Flag-gated agency/address reads bypass KV.

/** Suburbs ranked by recent for-sale asking-price drops (derived aggregate). */
export const listSuburbPriceDrops = cache(
  withRetryAndNotFound(
    async (stateCode: string = "", sort: string = "count", limit: number = 50): Promise<ListSuburbPriceDropsResponse | undefined> => { // eslint-disable-line @typescript-eslint/no-inferrable-types
      if (skipForBuild()) return undefined;

      const cacheKey = CACHE_KEYS.suburbPriceDrops(stateCode, sort, limit);
      const cached = await getCached<JsonValue>(cacheKey);
      if (cached != null) {
        try {
          return fromJson(ListSuburbPriceDropsResponseSchema, cached);
        } catch {
          // Schema drift / bad entry — fall through to a live fetch.
        }
      }

      const client = createHousingClient();
      const resp = await client.listSuburbPriceDrops({ stateCode, sort, limit });
      // Never cache an EMPTY response (same guard as getHousingOverview): a
      // transient empty during a backend redeploy would otherwise pin the board
      // until the next crawl flush or the 24h TTL.
      if (resp.suburbs.length > 0) {
        try {
          void setCached(cacheKey, toJson(ListSuburbPriceDropsResponseSchema, resp), PRICE_DROPS_TTL);
        } catch {
          // Serialization/caching must never break the request.
        }
      }
      return resp;
    },
  ),
);

/** Per-state price-drop + asking/sold rollup with an AU national row (derived aggregate). */
export const getPriceDropsOverview = cache(
  withRetryAndNotFound(
    async (): Promise<GetPriceDropsOverviewResponse | undefined> => {
      if (skipForBuild()) return undefined;

      const cacheKey = CACHE_KEYS.priceDropsOverview();
      const cached = await getCached<JsonValue>(cacheKey);
      if (cached != null) {
        try {
          return fromJson(GetPriceDropsOverviewResponseSchema, cached);
        } catch {
          // Schema drift / bad entry — fall through to a live fetch.
        }
      }

      const client = createHousingClient();
      const resp = await client.getPriceDropsOverview({});
      // Never cache an EMPTY response (same guard as getHousingOverview).
      if (resp.national != null || resp.states.length > 0) {
        try {
          void setCached(cacheKey, toJson(GetPriceDropsOverviewResponseSchema, resp), PRICE_DROPS_TTL);
        } catch {
          // Serialization/caching must never break the request.
        }
      }
      return resp;
    },
  ),
);

/**
 * Agencies ranked by recent asking-price cuts. This flag-gated surface carries
 * agency/agent names, so it deliberately bypasses the shared 24h KV layer. The
 * takedown runbook's revalidation clears ISR/Data Cache so subsequent renders
 * reach the backend kill switch instead of replaying pre-takedown data.
 */
export const listAgencyPriceStats = cache(
  withRetryAndNotFound(
    async (stateCode: string = "", sort: string = "drops", limit: number = 20): Promise<ListAgencyPriceStatsResponse | undefined> => { // eslint-disable-line @typescript-eslint/no-inferrable-types
      if (skipForBuild()) return undefined;

      const client = createHousingClient();
      return client.listAgencyPriceStats({ stateCode, sort, limit });
    },
  ),
);

/**
 * Individual addresses ranked by asking-price drop — the /price-drops address
 * board's default (all-states, biggest-%) view, fetched server-side to seed the
 * client board without a first-paint round-trip. Like the agency read, it
 * bypasses shared KV; the takedown revalidation clears ISR/Data Cache so later
 * renders consult the backend kill switch.
 *
 * ONE attempt, bounded by ADDRESS_SEED_TIMEOUT_MS. The seed is optional (the
 * board fetches for itself when it is empty) but the page waits for it. Measured
 * 2026-10-21: this RPC failed at the backend's 10s store deadline on every
 * call, and the default four attempts plus backoff held every /price-drops
 * render for 44s. A timeout gives up the seed, never the page; the backend
 * still finishes the query and caches a success for the next caller.
 */
export const ADDRESS_SEED_TIMEOUT_MS = 2_000;

// Connect's deadline_exceeded, duck-typed like withRetry.ts so this module
// keeps @connectrpc/connect's error class out of the SSR bundle path.
const CODE_DEADLINE_EXCEEDED = 4;
function isDeadlineExceeded(err: unknown): boolean {
  return (
    err !== null &&
    typeof err === "object" &&
    (err as { code?: unknown }).code === CODE_DEADLINE_EXCEEDED
  );
}

export const listAddressPriceDrops = cache(
  withRetryAndNotFound(
    async (stateCode: string = "", windowDays: number = 90, limit: number = 50, sort: string = "pct"): Promise<ListAddressPriceDropsResponse | undefined> => { // eslint-disable-line @typescript-eslint/no-inferrable-types
      if (skipForBuild()) return undefined;

      const client = createHousingClient();
      try {
        return await client.listAddressPriceDrops(
          { stateCode, windowDays, limit, sort },
          { timeoutMs: ADDRESS_SEED_TIMEOUT_MS },
        );
      } catch (err) {
        // Running out of the seed's own time budget is the designed outcome,
        // not a failure: the board fetches its rows in the browser. Logged as
        // a warning so it stops reading as a /price-drops runtime error (it was
        // 16 to 20 "All retries exhausted" errors a day in Dec 2026). Anything
        // else still goes to withRetryAndNotFound and is logged as an error.
        if (isDeadlineExceeded(err)) {
          console.warn(
            `[listAddressPriceDrops] address seed skipped after ${ADDRESS_SEED_TIMEOUT_MS}ms; the board loads its rows in the browser`,
          );
          return undefined;
        }
        throw err;
      }
    },
    { maxRetries: 0 },
  ),
);

/**
 * The equal-weighted discounting index (drop rate over time) behind the
 * /price-drops headline chart. Static ISR like the other aggregate reads
 * above — the route owns the lifetime and the transport bypasses Next's fetch
 * cache, preserving static rendering without a no-store POST. Gap days
 * (crawl outage 2026-08-13..15) are still included on the wire; the client
 * component is responsible for excluding isGap points before plotting.
 */
const emptyDropIndexSeries = (): GetDropIndexSeriesResponse =>
  create(GetDropIndexSeriesResponseSchema, { points: [], trackingSince: "" });

const getDropIndexSeriesOrUndefined = cache(
  withRetryAndNotFound(
    async (
      grain: string = "national", // eslint-disable-line @typescript-eslint/no-inferrable-types
      grainKey: string = "AU", // eslint-disable-line @typescript-eslint/no-inferrable-types
    ): Promise<GetDropIndexSeriesResponse> => {
      if (skipForBuild()) return emptyDropIndexSeries();

      const client = createHousingClient();
      return client.getDropIndexSeries({ grain, grainKey, from: "", to: "" });
    },
  ),
);

/**
 * @param grain 'national' | 'state' | 'suburb'
 * @param grainKey 'AU' | state code | sal_code
 */
export async function getDropIndexSeries(
  grain: string = "national", // eslint-disable-line @typescript-eslint/no-inferrable-types
  grainKey: string = "AU", // eslint-disable-line @typescript-eslint/no-inferrable-types
): Promise<GetDropIndexSeriesResponse> {
  const resp = await getDropIndexSeriesOrUndefined(grain, grainKey);
  return resp ?? emptyDropIndexSeries();
}

function matchSuburbSlug(
  suburbs: ReadonlyArray<{ salCode: string; salName: string; postcode: string }>,
  canonicalSlug: string,
): string | null {
  const exact = suburbs.find((s) => suburbSlug(s.salName, s.postcode) === canonicalSlug);
  if (exact) return exact.salCode;

  // Last resort: a name-only slug, when exactly one suburb in the state bears
  // that name. Keeps the ABS qualifier ("abbotsford-nsw", "ascot-ballarat-vic"):
  // only a postcode comes off.
  const nameOnly = canonicalSlug.replace(/-\d{4}$/, "");
  const byName = suburbs.filter((s) => suburbSlug(s.salName, "") === nameOnly);
  if (byName.length === 1) return byName[0]!.salCode;

  return null;
}

/**
 * Resolve a suburb's SAL code from its URL slug + state — lets the clean
 * /housing/[state]/[suburb] URL render WITHOUT the ?sal= fast-path (so the
 * canonical we advertise to crawlers actually resolves).
 *
 * Reads from the cached per-state suburb index (`getStateSuburbIndex`, 7d
 * `unstable_cache` under `tags: ["housing"]`) so suburb pages incur zero extra
 * `ListStateSuburbs` RPCs. Falls back to the bounded name query only if the
 * state index cache is unavailable (e.g., outside a Next render).
 */
export const resolveSuburbSalCode = cache(
  async (stateCode: string, slug: string): Promise<string | null> => {
    const canonicalSlug = slug.replace(/-+$/, "");

    try {
      const { getStateSuburbIndex } = await import("./getHousingStateIndex");
      const indexedSuburbs = await getStateSuburbIndex(stateCode);
      if (indexedSuburbs.length > 0) {
        return matchSuburbSlug(indexedSuburbs, canonicalSlug);
      }
    } catch {
      // Outside a Next render (unit tests) or transient state-index failure:
      // fall through to the bounded name query below.
    }

    // Strip the canonical postcode and optional ABS state qualifier before
    // searching. This keeps the fallback response to a handful of rows.
    const normalizedSlug = canonicalSlug
      .replace(/-\d{4}$/, "")
      .replace(new RegExp(`-${stateCode.toLowerCase()}$`), "");
    const query = normalizedSlug.replace(/-/g, " ");
    let res = await listStateSuburbs(stateCode, query, 50);
    if (!res) {
      throw new Error(`Unable to resolve suburb slug while ${stateCode} suburb data is unavailable`);
    }
    let match = res.suburbs.find((s) => suburbSlug(s.salName, s.postcode) === canonicalSlug);

    // Names containing punctuation (for example O'Connor) do not match their
    // space-normalised slug through ILIKE. Retry with the final word, still a
    // bounded query, and verify the full canonical slug locally.
    const fallbackQuery = normalizedSlug.split("-").at(-1) ?? query;
    if (!match && fallbackQuery !== query) {
      res = await listStateSuburbs(stateCode, fallbackQuery, 50);
      if (!res) {
        throw new Error(`Unable to resolve suburb slug while ${stateCode} suburb data is unavailable`);
      }
      match = res.suburbs.find((s) => suburbSlug(s.salName, s.postcode) === canonicalSlug);
    }

    if (match) return match.salCode;
    return matchSuburbSlug(res.suburbs, canonicalSlug);
  },
);

// ── Council hub ─────────────────────────────────────────────────────────────
//
// Both reads use the unpatched transport plus an Upstash last-good layer that
// is written only for a POPULATED response and read back only when populated — an empty
// entry is a miss, never a hit (the /politicians 2026-07-31 lesson).

function readCouncilCache<T>(
  schema: Parameters<typeof fromJson>[0],
  cached: JsonValue | null,
  isPopulated: (value: T) => boolean,
): T | undefined {
  if (cached == null) return undefined;
  try {
    const parsed = fromJson(schema, cached) as T;
    return isPopulated(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function writeCouncilCache(schema: Parameters<typeof toJson>[0], key: string, value: unknown): void {
  try {
    void setCached(key, toJson(schema, value as never) as JsonValue, HOUSING_TTL);
  } catch {
    // A cache write must never break a render.
  }
}

/** A ListCouncils response worth caching or serving from cache: any council. */
export function isPopulatedCouncilList(r: ListCouncilsResponse): boolean {
  return r.councils.length > 0;
}

/**
 * A council profile worth caching: identity present AND, when the council has
 * member suburbs, the member-suburb block too. The store tolerates a failed
 * member-suburb query (empty section), and pinning that for the 24h TTL would
 * serve a hub with no map, table or rollups.
 */
export function isPopulatedCouncilProfile(r: GetCouncilProfileResponse): boolean {
  const p = r.profile;
  if (!p?.summary?.lgaCode) return false;
  return p.summary.memberSuburbCount === 0 || (p.suburbs?.length ?? 0) > 0;
}

/** Every council with a page in one state, largest first. */
export const listCouncils = cache(
  withRetryAndNotFound(
    async (stateCode: string): Promise<ListCouncilsResponse | undefined> => {
      if (skipForBuild()) return undefined;
      const key = CACHE_KEYS.councils(stateCode);
      const populated = isPopulatedCouncilList;
      const hit = readCouncilCache<ListCouncilsResponse>(ListCouncilsResponseSchema, await getCached<JsonValue>(key), populated);
      if (hit) return hit;
      const resp = await createHousingClient().listCouncils({ stateCode });
      if (populated(resp)) writeCouncilCache(ListCouncilsResponseSchema, key, resp);
      return resp;
    },
  ),
);

/**
 * One council's hub. Throws NotFoundError for a slug no council holds, so the
 * page can 404 rather than render an empty shell.
 */
export const getCouncilProfile = cache(
  withRetryAndThrowNotFound(
    async (stateCode: string, rawSlug: string): Promise<GetCouncilProfileResponse | undefined> => {
      if (skipForBuild()) return undefined;
      // The API lower-cases and trims the slug; key the cache the same way so
      // /council/Sydney and /council/sydney share one entry (the page then
      // redirects to the canonical URL).
      const slug = rawSlug.trim().toLowerCase();
      const key = CACHE_KEYS.councilProfile(stateCode, slug);
      const populated = isPopulatedCouncilProfile;
      const hit = readCouncilCache<GetCouncilProfileResponse>(GetCouncilProfileResponseSchema, await getCached<JsonValue>(key), populated);
      if (hit) return hit;
      const resp = await createHousingClient().getCouncilProfile({ stateCode, slug });
      if (populated(resp)) writeCouncilCache(GetCouncilProfileResponseSchema, key, resp);
      return resp;
    },
  ),
);
