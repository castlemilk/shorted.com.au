"use server";

import {
  CACHE_KEYS,
  TOP_PAGE_TTL,
  deleteCached,
  getCached,
  setCached,
} from "~/@/lib/kv-cache";
import { getTopShortsData } from "../getTopShorts";
import {
  calculateMovers,
  type TimePeriod,
} from "~/@/lib/shorts-calculations";
import { type TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";
import { siteConfig } from "~/@/config/site";
import { isEligibleTopShortsInstrument } from "~/@/lib/top-shorts-filter";
import { isCachedShortsDataStale } from "~/@/lib/cache-freshness";
import { toTopRows, type TopRow } from "./top-rows";

/**
 * Serialized time series point for caching
 */
export interface SerializedTimeSeriesPoint {
  timestamp?: string;
  shortPosition: number;
}

/**
 * Serialized time series data for caching
 */
export interface SerializedTimeSeriesData {
  productCode: string;
  name: string;
  latestShortPosition: number;
  points: SerializedTimeSeriesPoint[];
  max?: SerializedTimeSeriesPoint;
  min?: SerializedTimeSeriesPoint;
}

/**
 * Mover cards only use summary fields. The cached series keep every point; the
 * table gets them projected (toTopRows).
 */
export type SerializedMoverSummary = Pick<
  SerializedTimeSeriesData,
  "productCode" | "name" | "latestShortPosition"
>;

export interface SerializedMoversData {
  biggestGainers: Array<SerializedMoverSummary & { change: number }>;
  biggestLosers: Array<SerializedMoverSummary & { change: number }>;
  mostVolatile: Array<SerializedMoverSummary & { volatility: number }>;
}

/**
 * Stock item for SEO structured data
 */
export interface StockListItem {
  productCode: string;
  name: string;
  shortPercentage: number;
  url: string;
  rank: number;
}

/**
 * Complete top page data returned from server action
 */
export interface TopPageData {
  timeSeries: SerializedTimeSeriesData[];
  movers: SerializedMoversData;
  stockListItems: StockListItem[];
  /** The newest ASIC report among the series, or undefined when none carries a date. */
  lastUpdated?: string;
  period: TimePeriod;
}

/**
 * Serialize TimeSeriesData to plain object for caching
 */
function toFiniteNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function serializeTimestamp(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && "seconds" in value) {
    const timestamp = value as { seconds?: bigint | number | string; nanos?: number };
    const seconds = Number(timestamp.seconds ?? 0);
    if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
    const nanos = Number(timestamp.nanos ?? 0);
    return new Date(seconds * 1000 + nanos / 1000000).toISOString();
  }
  return undefined;
}

function serializeTimeSeriesPoint(point: unknown): SerializedTimeSeriesPoint {
  const raw =
    point && typeof point === "object"
      ? (point as { timestamp?: unknown; shortPosition?: unknown })
      : {};
  return {
    timestamp: serializeTimestamp(raw.timestamp),
    shortPosition: toFiniteNumber(raw.shortPosition),
  };
}

function serializeTimeSeriesData(data: TimeSeriesData): SerializedTimeSeriesData {
  const raw = data as TimeSeriesData & {
    points?: unknown[];
    max?: unknown;
    min?: unknown;
    latestShortPosition?: unknown;
    percentageShorted?: unknown;
  };
  const points = Array.isArray(raw.points)
    ? raw.points.map(serializeTimeSeriesPoint)
    : [];

  return {
    productCode: raw.productCode ?? "",
    name: raw.name ?? raw.productCode ?? "",
    latestShortPosition: toFiniteNumber(
      raw.latestShortPosition ?? raw.percentageShorted,
    ),
    points,
    max: raw.max ? serializeTimeSeriesPoint(raw.max) : undefined,
    min: raw.min ? serializeTimeSeriesPoint(raw.min) : undefined,
  };
}

/**
 * Serialize the five visible items in each mover card without point histories.
 * Accepts both calculated movers and legacy cache entries with extra fields.
 */
function serializeMoversData(movers: SerializedMoversData): SerializedMoversData {
  const serializeStock = (s: SerializedMoverSummary): SerializedMoverSummary => ({
    productCode: s.productCode,
    name: s.name,
    latestShortPosition: s.latestShortPosition,
  });

  return {
    biggestGainers: movers.biggestGainers.slice(0, 5).map((item) => ({
      ...serializeStock(item),
      change: item.change,
    })),
    biggestLosers: movers.biggestLosers.slice(0, 5).map((item) => ({
      ...serializeStock(item),
      change: item.change,
    })),
    mostVolatile: movers.mostVolatile.slice(0, 5).map((item) => ({
      ...serializeStock(item),
      volatility: item.volatility,
    })),
  };
}

/**
 * Generate stock list items for SEO structured data
 */
function generateStockListItems(
  timeSeries: SerializedTimeSeriesData[],
  limit = 20
): StockListItem[] {
  return timeSeries.slice(0, limit).map((stock, index) => ({
    productCode: stock.productCode,
    name: stock.name || stock.productCode,
    shortPercentage: stock.latestShortPosition,
    url: `${siteConfig.url}/shorts/${stock.productCode}`,
    rank: index + 1,
  }));
}

/**
 * The newest report date in the data. Never the present moment: ASIC publishes four trading days
 * later, so a page that failed to read its data said "as of" a day no report exists for.
 */
function getLastUpdatedTimestamp(timeSeries: SerializedTimeSeriesData[]): string | undefined {
  // Find the most recent timestamp across all time series
  let latestTimestamp = 0;

  for (const series of timeSeries) {
    if (series.points && series.points.length > 0) {
      const lastPoint = series.points[series.points.length - 1];
      if (lastPoint?.timestamp) {
        const ts = new Date(lastPoint.timestamp).getTime();
        if (ts > latestTimestamp) {
          latestTimestamp = ts;
        }
      }
    }
  }

  return latestTimestamp > 0
    ? new Date(latestTimestamp).toISOString()
    : undefined;
}

/**
 * Structural usability. Shared by the cache read and the post-build write, so
 * the freshness guard below is deliberately NOT part of it — freshly built data
 * is whatever the API just said and must be served and stored even when the
 * source itself is lagging.
 */
function isUsableTopPageData(data: TopPageData | null): data is TopPageData {
  return (
    !!data &&
    Array.isArray(data.timeSeries) &&
    data.timeSeries.some(
      (stock) =>
        !!stock?.productCode && toFiniteNumber(stock.latestShortPosition) > 0,
    ) &&
    data.timeSeries.every(isEligibleTopShortsInstrument) &&
    data.stockListItems.every(isEligibleTopShortsInstrument) &&
    data.movers.biggestGainers.every(isEligibleTopShortsInstrument) &&
    data.movers.biggestLosers.every(isEligibleTopShortsInstrument) &&
    data.movers.mostVolatile.every(isEligibleTopShortsInstrument)
  );
}

async function buildTopPageData(
  period: TimePeriod,
  limit: number,
): Promise<TopPageData> {
  // Fetch raw data
  const response = await getTopShortsData(period, limit, 0);
  const rawTimeSeries = (response?.timeSeries ?? []).filter(
    isEligibleTopShortsInstrument,
  );

  // Calculate movers from raw data (before serialization)
  const rawMovers = calculateMovers(rawTimeSeries);

  // Serialize for caching
  const timeSeries = rawTimeSeries.map(serializeTimeSeriesData);
  const movers = serializeMoversData(rawMovers);

  // Generate SEO items for structured data
  const stockListItems = generateStockListItems(timeSeries, 20);

  // Get last updated timestamp
  const lastUpdated = getLastUpdatedTimestamp(timeSeries);

  return {
    timeSeries,
    movers,
    stockListItems,
    lastUpdated,
    period,
  };
}

/**
 * Fetches all data needed for the /top page with Redis caching.
 * Combines getTopShortsData + calculateMovers into a single cached response.
 *
 * @param period - Time period for analysis ("1m", "3m", "6m", "1y")
 * @param limit - Number of stocks to fetch (default 100)
 * @returns Complete top page data including time series, movers, and SEO items
 */
export async function getTopPageData(
  period: TimePeriod = "3m",
  limit = 100
): Promise<TopPageData> {
  const cacheKey = CACHE_KEYS.topPageData(period, limit);

  const cached = await getCached<TopPageData>(cacheKey);
  // A cached entry must be structurally usable AND not frozen. The age check is
  // intrinsic (no extra fetch on the hot path) and exists because of the
  // 2026-08-21 Upstash command-cap incident, where the cache went read-only:
  // DELs and SETs were rejected while reads kept being served, so this entry —
  // and the /top title built from it — sat on the same ASIC date for days. See
  // isCachedShortsDataStale for the bound and its rationale.
  if (isUsableTopPageData(cached) && !isCachedShortsDataStale(cached.timeSeries)) {
    // Existing cache entries may still contain ten movers and duplicate point
    // histories. Normalize the response without changing the data's freshness.
    return { ...cached, movers: serializeMoversData(cached.movers) };
  }
  if (cached !== null) {
    // Best-effort: during a read-only-cache incident this DEL is exactly what is
    // failing, which is why the age check above (not the delete) is the fix.
    await deleteCached(cacheKey);
  }

  const pageData = await buildTopPageData(period, limit);
  if (isUsableTopPageData(pageData)) {
    setCached(cacheKey, pageData, TOP_PAGE_TTL).catch((error) => {
      console.error(`Failed to cache top page data for key ${cacheKey}:`, error);
    });
  }

  return pageData;
}

/** What the /top island holds for a period: its table rows and mover cards. */
export interface TopPeriodData {
  rows: TopRow[];
  movers: SerializedMoversData;
}

/**
 * Client-callable version for period changes.
 * Uses the same caching mechanism, and answers with the projected rows the
 * page hands the island, not the cached series.
 *
 * Next 14.2 derives an action's ID from this file's absolute path and the
 * export name alone (sha1, empty salt), so builds made at the same path share
 * it (every Vercel remote build runs in /vercel/path0). A tab loaded before a
 * deploy, or from the build a rollback replaced, then calls the other build's
 * function under that ID. A new reply shape therefore takes a new name: this
 * one replaced getTopPageDataForPeriod, which answered with TopPageData.
 */
export async function getTopRowsForPeriod(
  period: TimePeriod
): Promise<TopPeriodData> {
  const { timeSeries, movers } = await getTopPageData(period, 100);
  return { rows: toTopRows(timeSeries), movers };
}
