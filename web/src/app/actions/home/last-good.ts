import { getCached, setCached } from "~/@/lib/kv-cache";
import type {
  HomeFigures,
  HomeMovers,
  HomeRanking,
  HomeTreemapPeriod,
} from "~/@/lib/home/model";
import { isIsoDay } from "~/@/lib/home/series";

/**
 * The home page's ASIC parts as last read in full, kept apart from the sync's
 * daily flush (`cache:homepage:` and `cache:top:` are deleted on every sync;
 * this key is not under either). Written only from a complete fresh read,
 * served only when a fresh read of the ranking failed, and always labelled as
 * saved (`status.fromLastGood`), so the page shows its own date and asks to be
 * retried within a minute. Never re-dated, never merged with a fresh read.
 */
export const HOME_LAST_GOOD_KEY = "cache:last-good:home-model:v1";
export const HOME_LAST_GOOD_SECONDS = 48 * 60 * 60;

export interface HomeSnapshot {
  asAt: string;
  figures: HomeFigures;
  ranking: HomeRanking;
  movers1m: HomeMovers | null;
  treemap: HomeTreemapPeriod[];
}

/** A snapshot whose shape can be served: a dated ranking with rows. */
export function isUsableSnapshot(value: unknown): value is HomeSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<HomeSnapshot>;
  return (
    isIsoDay(snapshot.asAt) &&
    !!snapshot.ranking &&
    Array.isArray(snapshot.ranking.rows) &&
    snapshot.ranking.rows.length > 0 &&
    Array.isArray(snapshot.ranking.dates) &&
    snapshot.ranking.to === snapshot.asAt &&
    !!snapshot.figures &&
    Array.isArray(snapshot.treemap)
  );
}

export async function readHomeSnapshot(): Promise<HomeSnapshot | null> {
  const saved = await getCached<unknown>(HOME_LAST_GOOD_KEY).catch(() => null);
  return isUsableSnapshot(saved) ? saved : null;
}

export function saveHomeSnapshot(snapshot: HomeSnapshot): void {
  if (!isUsableSnapshot(snapshot)) return;
  void setCached(HOME_LAST_GOOD_KEY, snapshot, HOME_LAST_GOOD_SECONDS).catch(() => false);
}
