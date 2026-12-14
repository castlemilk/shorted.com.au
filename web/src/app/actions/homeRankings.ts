import { latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { isCachedShortsDataStale } from "~/@/lib/cache-freshness";
import { getCached, setCached } from "~/@/lib/kv-cache";
import { isEligibleTopShortsInstrument } from "~/@/lib/top-shorts-filter";
import type { TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";

export type RankingRow = Pick<TimeSeriesData, "productCode" | "name" | "latestShortPosition">;
type Snapshot = { positionDate: string; rows: RankingRow[] };
export type HomeRankings = Snapshot & { lastGood: boolean };

// A small, dated backup independent of the daily homepage flush. Never
// feed it to the charts, replace it with an empty read, or re-date it.
const BACKUP_KEY = "cache:last-good:home-rankings:v1";
const BACKUP_SECONDS = 48 * 60 * 60;

export function validRankings(rows: RankingRow[]): boolean {
  const codes = new Set<string>();
  for (const row of rows) {
    if (
      !row ||
      !isEligibleTopShortsInstrument(row) ||
      codes.has(row.productCode) ||
      !Number.isFinite(row.latestShortPosition) ||
      row.latestShortPosition <= 0
    )
      return false;
    codes.add(row.productCode);
  }
  return rows.length > 0;
}

export async function homeRankings(
  series: readonly TimeSeriesData[] | undefined,
  asOf: Date | null,
): Promise<HomeRankings | null> {
  const first = series?.slice(0, 10);
  if (
    asOf &&
    first &&
    validRankings(first) &&
    first.every((row) => latestAsicDataDate([row])?.getTime() === asOf.getTime())
  ) {
    const snapshot = {
      positionDate: asOf.toISOString(),
      rows: first.map(({ productCode, name, latestShortPosition }) => ({
        productCode,
        name,
        latestShortPosition,
      })),
    };
    const stale = isCachedShortsDataStale(first);
    if (!stale && first.length === 10) {
      void setCached(BACKUP_KEY, snapshot, BACKUP_SECONDS).catch(() => false);
    }
    return { ...snapshot, lastGood: stale };
  }
  const saved = await getCached<Snapshot>(BACKUP_KEY).catch(() => null);
  if (
    !saved ||
    !Array.isArray(saved.rows) ||
    saved.rows.length !== 10 ||
    !validRankings(saved.rows) ||
    !Number.isFinite(Date.parse(saved.positionDate))
  )
    return null;
  return { ...saved, lastGood: true };
}
