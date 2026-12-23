/**
 * Plain series from the shapes the top-shorts reads answer in, and the
 * comparisons and the shared date axis built over them. Pure.
 *
 * A GetTopShorts row arrives three ways: protobuf (`timestamp.seconds` a
 * bigint), a KV entry (`seconds` a string) and an edge read (an RFC 3339
 * string). All three become ISO calendar days read in Sydney time, which is
 * the date ASIC reported, whether the API stored the day at UTC or Sydney
 * midnight.
 */
import { timestampToMs } from "~/@/lib/cache-freshness";
import { formatDay } from "~/@/lib/format-figures";
import {
  compareShortPositions,
  type ComparisonReason,
} from "~/@/lib/stocks/short-comparison";

/** One dated short position, percent of issued capital. */
export interface SeriesPoint {
  date: string;
  pct: number;
}

/** A top-shorts row reduced to what the home page uses. Points ascend by date. */
export interface HomeSeries {
  code: string;
  /** The name as the API sent it (not yet cleaned). */
  name: string;
  points: SeriesPoint[];
}

/** The loose shape of a GetTopShorts row from any of its three transports. */
export interface LooseTopShortsRow {
  productCode?: string | null;
  name?: string | null;
  industry?: string | null;
  latestShortPosition?: number | null;
  points?: ReadonlyArray<{
    timestamp?: unknown;
    shortPosition?: number | null;
  } | null> | null;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const SYDNEY_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Australia/Sydney",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** A real calendar day written YYYY-MM-DD. */
export function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DAY.exec(value);
  if (!match) return false;
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return day.toISOString().slice(0, 10) === value;
}

/** The Sydney calendar day of an instant in epoch milliseconds. */
export function sydneyDayOfMs(ms: number): string {
  const parts = SYDNEY_DAY.formatToParts(new Date(ms));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * The ISO day a timestamp names, in any of its transport shapes, or null.
 * A bare YYYY-MM-DD string is taken as the day it names.
 */
export function isoDayOf(value: unknown): string | null {
  if (isIsoDay(value)) return value;
  const ms = timestampToMs(value);
  return ms === null ? null : sydneyDayOfMs(ms);
}

/** An instant in any transport shape as an ISO timestamp string, or null. */
export function isoTimestampOf(value: unknown): string | null {
  if (isIsoDay(value)) return value;
  const ms = timestampToMs(value);
  return ms === null ? null : new Date(ms).toISOString();
}

/**
 * A plain series from an API row, or null when the row has no code or no
 * dated point with a finite, non-negative percent. Points are sorted by date;
 * a date seen twice keeps its last value.
 */
export function toHomeSeries(row: LooseTopShortsRow | null | undefined): HomeSeries | null {
  const code = row?.productCode?.trim().toUpperCase();
  if (!row || !code) return null;
  const byDate = new Map<string, number>();
  for (const point of row.points ?? []) {
    const date = isoDayOf(point?.timestamp);
    const pct = point?.shortPosition;
    if (!date || typeof pct !== "number" || !Number.isFinite(pct) || pct < 0) continue;
    byDate.set(date, pct);
  }
  if (byDate.size === 0) return null;
  const points = [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, pct]) => ({ date, pct }));
  return { code, name: row.name?.trim() ?? "", points };
}

/** The newest point date across every series: the report date the read shows. */
export function newestDate(series: readonly HomeSeries[]): string | null {
  let newest: string | null = null;
  for (const item of series) {
    const last = item.points.at(-1)?.date;
    if (last && (newest === null || last > newest)) newest = last;
  }
  return newest;
}

/**
 * The earliest first-point date across a read's series: the first report
 * after the period's cut-off that any of its stocks appears in. Stands in for
 * a trading calendar the web does not have.
 */
export function firstSession(series: readonly HomeSeries[]): string | null {
  let first: string | null = null;
  for (const item of series) {
    const date = item.points[0]?.date;
    if (date && (first === null || date < first)) first = date;
  }
  return first;
}

/** A change over a period, or null with the reason in a few words. */
export type PeriodChange =
  | { change: number; note?: undefined }
  | { change: null; note: string };

/** compareShortPositions' reasons, in the few words a row note takes. */
const COMPARISON_NOTES: Record<ComparisonReason, string> = {
  consolidation: "Share consolidation in the period",
  "shares-on-issue": "Shares on issue changed",
  "missing-dates": "No comparable report dates",
};

/** Keep a figure to four places: enough for any display, less noise in JSON. */
export function tidy(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * The change over a period: the row's last point minus its first, in
 * percentage points, only when the comparison runs from the period's first
 * session to the page's report date. Otherwise null and why.
 *
 * - fewer than two points: nothing to compare;
 * - last point not on `to`: the row's figure is older than the report;
 * - first point after `from`: the row was not reported at the period's start;
 * - the comparison crosses a known share consolidation (compareShortPositions).
 */
export function periodChange(
  series: HomeSeries,
  from: string,
  to: string,
  label: string,
): PeriodChange {
  const first = series.points[0];
  const last = series.points.at(-1);
  if (!first || !last || series.points.length < 2) {
    return { change: null, note: `Fewer than two reports in ${label}` };
  }
  if (last.date !== to) {
    return { change: null, note: `Latest figure is from ${formatDay(last.date)}` };
  }
  if (first.date !== from) {
    return { change: null, note: `Not reported on ${formatDay(from)}` };
  }
  const comparison = compareShortPositions(series.code, first, last);
  if (comparison.change === null) {
    return { change: null, note: COMPARISON_NOTES[comparison.reason] };
  }
  return { change: tidy(comparison.change) };
}

/**
 * One date axis for many series, at most `maxPoints` long.
 *
 * The axis is the union of every series' dates. When that is longer than
 * `maxPoints` (the API thins a list series to 60 points, and stocks thinned
 * from different session counts drop different dates), the dates the fewest
 * series carry are dropped first, never the first or the last. Each series is
 * then read off the axis: its value on that date, or null where it has none
 * (a gap: not reported, or a point the API thinned). Values keep two places.
 */
export function alignSeries(
  series: readonly HomeSeries[],
  maxPoints: number,
): { dates: string[]; values: (number | null)[][] } {
  const carriers = new Map<string, number>();
  for (const item of series) {
    for (const point of item.points) {
      carriers.set(point.date, (carriers.get(point.date) ?? 0) + 1);
    }
  }
  let dates = [...carriers.keys()].sort();
  const limit = Math.max(2, Math.floor(maxPoints));
  if (dates.length > limit) {
    const first = dates[0]!;
    const last = dates.at(-1)!;
    const droppable = dates
      .filter((date) => date !== first && date !== last)
      .sort((a, b) => carriers.get(a)! - carriers.get(b)! || (a < b ? -1 : 1));
    const drop = new Set(droppable.slice(0, dates.length - limit));
    dates = dates.filter((date) => !drop.has(date));
  }
  const values = series.map((item) => {
    const byDate = new Map(item.points.map((point) => [point.date, point.pct]));
    return dates.map((date) => {
      const value = byDate.get(date);
      return value === undefined ? null : Math.round(value * 100) / 100;
    });
  });
  return { dates, values };
}
