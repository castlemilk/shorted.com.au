import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { StockService } from "~/gen/shorts/v1alpha1/stock_pb";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { SHORTS_API_URL, serverFetchOutsideNextCache } from "./config";
import { withRetryAndNotFound } from "./withRetry";
import {
  STOCK_PAGE_CACHE_SECONDS,
  normalizeStockPageCacheCode,
  stockPageCacheTags,
} from "./stockPageCache";

/** One ASIC report: its date and the percentage of shares reported short. */
export interface DailyShortPoint {
  /** The report date, YYYY-MM-DD. */
  date: string;
  pct: number;
  basisChanged?: boolean;
  reportedShortPositions?: number;
  totalProductInIssue?: number;
}

/**
 * A stock's complete short-position record, one point per ASIC report, oldest
 * first.
 *
 * This is the series to compute FROM. getStockData's long periods (5Y, 10Y,
 * MAX) are weekly averages, the right shape for a chart and the wrong one for
 * a figure: the latest point is a week's mean labelled with its Monday, a
 * peak is flattened into its week, and every trailing-window change is taken
 * between two means. On WBT that put the all-time high at 8.75% against the
 * 8.91% ASIC reported on 1 February 2024.
 *
 * Fetched straight from the API, not the edge read: /edge/v1/stock/{code}/data
 * forwards only `period`, so it would drop full_resolution and serve the
 * weekly buckets under this name. Cache the date, percentage and any change
 * in shares on issue, plus exact counts for the latest observation.
 *
 * Resolves to [] when the series is unavailable; callers omit what they
 * cannot compute.
 */
export const getDailyShortSeries = cache(
  async (productCode: string): Promise<DailyShortPoint[]> =>
    (await fetchCached(productCode)) ?? [],
);

const fetchCached = withRetryAndNotFound(
  async (productCode: string): Promise<DailyShortPoint[]> => {
    const code = normalizeStockPageCacheCode(productCode);
    return unstable_cache(
      async () => toDailyPoints(await fetchFullResolution(code)),
      ["stock-daily-short-series-v3", code],
      {
        tags: stockPageCacheTags("stock-daily-series", code),
        revalidate: STOCK_PAGE_CACHE_SECONDS,
      },
    )();
  },
);

async function fetchFullResolution(productCode: string) {
  const transport = createConnectTransport({
    fetch: serverFetchOutsideNextCache,
    baseUrl: SHORTS_API_URL,
  });
  const client = createClient(StockService, transport);
  return client.getStockData({
    productCode,
    period: "max",
    fullResolution: true,
  });
}

/**
 * Reduces API points to dated percentages: undated or non-numeric points are
 * dropped, one point is kept per date (the last), and the result is sorted.
 * Accepts both wire shapes of a timestamp: a protobuf Timestamp (seconds as a
 * bigint or number) and an ISO string.
 */
export function toDailyPoints(
  series: {
    points?: Array<{
      timestamp?: unknown;
      shortPosition?: number;
      reportedShortPositions?: number;
      totalProductInIssue?: number;
    }>;
  } | undefined,
): DailyShortPoint[] {
  const byDate = new Map<string, { pct: number; issued?: number }>();
  let latest: DailyShortPoint | undefined;
  for (const p of series?.points ?? []) {
    const date = isoDate(p.timestamp);
    const pct = p.shortPosition;
    if (!date || pct === undefined || !Number.isFinite(pct) || pct < 0) continue;

    const issued = p.totalProductInIssue;
    const hasIssuedCount = issued !== undefined && Number.isSafeInteger(issued) && issued > 0;
    byDate.set(date, { pct, issued: hasIssuedCount ? issued : undefined });
    if (!latest || date >= latest.date) {
      const reported = p.reportedShortPositions;
      // The proto3 count does not retain presence. A stored zero and SQL
      // NULL both decode as zero, so only a positive count is attributable.
      const hasShortCount = reported !== undefined && Number.isSafeInteger(reported) && reported > 0;
      latest = {
        date,
        pct,
        ...(hasShortCount ? { reportedShortPositions: reported } : {}),
        ...(hasIssuedCount ? { totalProductInIssue: issued } : {}),
      };
    }
  }
  // Sort and resolve duplicate dates before detecting changes. Store a boundary
  // flag rather than caching every historical share count.
  let previousIssued: number | undefined;
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, { pct, issued }]) => {
      const point = date === latest?.date ? latest : { date, pct };
      const changed = issued !== undefined && previousIssued !== undefined && issued !== previousIssued;
      if (issued !== undefined) previousIssued = issued;
      return changed ? { ...point, basisChanged: true } : point;
    });
}

function isoDate(value: unknown): string | null {
  let ms: number | null = null;
  if (typeof value === "string") {
    ms = new Date(value).getTime();
  } else if (value && typeof value === "object" && "seconds" in value) {
    const seconds = Number((value as { seconds?: bigint | number | string }).seconds ?? 0);
    ms = seconds > 0 ? seconds * 1000 : null;
  }
  if (ms === null || !Number.isFinite(ms)) return null;
  // Report dates are stored at midnight UTC, so the UTC date is the report date.
  return new Date(ms).toISOString().slice(0, 10);
}

/** A report date as a Date at midnight UTC. */
export function reportDate(point: DailyShortPoint): Date {
  return new Date(`${point.date}T00:00:00Z`);
}
