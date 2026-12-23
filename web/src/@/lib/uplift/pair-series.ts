import { lastAtOrBefore } from "~/@/components/uplift/chart/scale";
import type { ChartPoint } from "~/@/components/charts/types";

const DAY = 86_400_000;
const day = (t: number) => Math.floor(t / DAY) * DAY;
const last = (points: readonly ChartPoint[]) => points[points.length - 1]!;

export interface PairSeries {
  /** Evenly spaced days, YYYY-MM-DD, the last one the newest report. */
  labels: string[];
  a: (number | null)[];
  b: (number | null)[];
}

/**
 * Two stocks on one even time axis. Each value is the stock's last one on or before the day,
 * and there is none before its first or after its last. Null when either has no history.
 */
export function pairSeries(
  a: readonly ChartPoint[],
  b: readonly ChartPoint[],
  { most = 130, overlap = false }: { most?: number; /** Start where both have a value. */ overlap?: boolean } = {},
): PairSeries | null {
  if (a.length < 2 || b.length < 2) return null;
  const starts = [day(a[0]!.t), day(b[0]!.t)] as const;
  const from = overlap ? Math.max(...starts) : Math.min(...starts);
  const to = Math.max(day(last(a).t), day(last(b).t));
  if (to <= from) return null;
  const step = Math.max(1, Math.ceil((to - from) / DAY / most)) * DAY;
  const days: number[] = [];
  for (let t = to; t >= from; t -= step) days.unshift(t);
  const read = (points: readonly ChartPoint[]) =>
    days.map((t) => {
      // A whole day of slack: a report is stamped at some hour of its own day.
      const at = lastAtOrBefore(points, t, DAY - 1);
      return at < 0 || t > day(last(points).t) ? null : points[at]!.v;
    });
  return {
    labels: days.map((t) => new Date(t).toISOString().slice(0, 10)),
    a: read(a),
    b: read(b),
  };
}

/** A line as an index: its first value is 100. */
export function rebased(values: readonly (number | null)[]): (number | null)[] {
  const base = values.find((value) => value !== null && value > 0);
  return values.map((value) => (value === null || !base ? null : (value / base) * 100));
}

/** The first line less the second, where both have a value. */
export function gapOf({ a, b }: PairSeries): (number | null)[] {
  return a.map((value, index) => {
    const other = b[index];
    return value === null || other === null || other === undefined ? null : value - other;
  });
}
