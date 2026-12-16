"use client";

import type { SeriesCacheStats } from "@paprika/chart-kit/cache";
import {
  clearClientApiCache,
  getClientApiCacheStats,
} from "~/@/lib/client-api";
import {
  clearStockDataCache,
  getStockDataCacheStats,
} from "~/@/lib/stock-data-service";

export interface DashboardCacheBucketSummary {
  label: string;
  entries: number;
  saved: number;
  misses: number;
  hitRate: number;
}

export interface DashboardCacheSummary {
  totalLookups: number;
  totalSaved: number;
  misses: number;
  coalesced: number;
  staleHits: number;
  entries: number;
  hitRate: number;
  buckets: DashboardCacheBucketSummary[];
}

function summarizeBucket(label: string, stats: SeriesCacheStats): DashboardCacheBucketSummary {
  const saved = stats.hits + stats.staleHits + stats.coalesced;
  const lookups = saved + stats.misses;
  return {
    label,
    entries: stats.size,
    saved,
    misses: stats.misses,
    hitRate: lookups > 0 ? saved / lookups : 0,
  };
}

/** Aggregate live client-side `@paprika/chart-kit/cache` metrics across dashboard data sources. */
export function getDashboardCacheSummary(): DashboardCacheSummary {
  const market = getStockDataCacheStats();
  const shorts = getClientApiCacheStats();

  const rawBuckets: Array<[string, SeriesCacheStats]> = [
    ["Short Series", shorts.series],
    ["Market History", market.historical],
    ["Live Quotes", market.quotes],
    ["Correlations", market.correlations],
    ["Stock Summaries", shorts.summaries],
    ["Top Shorts & Maps", shorts.topShorts],
  ];

  let hits = 0;
  let staleHits = 0;
  let coalesced = 0;
  let misses = 0;
  let entries = 0;

  const allStats: SeriesCacheStats[] = [
    shorts.series,
    shorts.details,
    shorts.summaries,
    shorts.topShorts,
    shorts.treemap,
    market.quotes,
    market.historical,
    market.correlations,
  ];

  for (const s of allStats) {
    hits += s.hits;
    staleHits += s.staleHits;
    coalesced += s.coalesced;
    misses += s.misses;
    entries += s.size;
  }

  const totalSaved = hits + staleHits + coalesced;
  const totalLookups = totalSaved + misses;

  return {
    totalLookups,
    totalSaved,
    misses,
    coalesced,
    staleHits,
    entries,
    hitRate: totalLookups > 0 ? totalSaved / totalLookups : 0,
    buckets: rawBuckets.map(([label, stats]) => summarizeBucket(label, stats)),
  };
}

/** Clear all client-side dashboard series & quote caches for a fresh reload. */
export function clearAllDashboardCaches(): void {
  clearStockDataCache();
  clearClientApiCache();
}
