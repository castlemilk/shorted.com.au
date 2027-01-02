import type { HomeRow } from "./home-shorts";

/** What the lines of the explorer share: a path, and the day that a pointer is over. Tested alone. */

export function linePath(xs: readonly number[], ys: readonly number[]): string {
  return xs.map((x, index) => `${index ? "L" : "M"}${x} ${ys[index]}`).join("");
}

const DAY = 86_400_000;
/** The day of a point, in days since 1970: what one row's pointer tells the others. */
export function dayAt({ series }: HomeRow, index: number): number {
  return Date.parse(series.start) / DAY + series.days[index]!;
}
/** The point nearest to a day, or -1 when the row had no report yet. */
export function pointAt({ series }: HomeRow, day: number): number {
  const offset = day - Date.parse(series.start) / DAY;
  if (!series.days.length || offset < -3) return -1;
  let best = 0;
  series.days.forEach((other, index) => {
    if (Math.abs(other - offset) < Math.abs(series.days[best]! - offset)) best = index;
  });
  return best;
}
/** The point nearest to a share of the way along a row's line. */
export function pointAlong(row: HomeRow, share: number): number {
  const { days } = row.series;
  return pointAt(row, dayAt(row, 0) + Math.max(0, Math.min(1, share)) * (days.at(-1) ?? 0));
}

/**
 * The first report of a row that has less history than the period asked for, else undefined.
 * A tenth of the period may be missing before it is worth a word.
 */
export function shortHistory(row: HomeRow, rows: readonly HomeRow[]): string | undefined {
  const starts = rows.flatMap(({ series }) => (series.start ? [Date.parse(series.start)] : []));
  if (!row.series.start || starts.length === 0) return undefined;
  const first = Math.min(...starts);
  const own = Date.parse(row.series.start);
  const end = own + (row.series.days.at(-1) ?? 0) * DAY;
  return own - first > (end - first) / 10 ? row.series.start : undefined;
}

/** `2100000000` as `$2.1b`. */
export function dollars(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}b`;
  if (value >= 1e6) return `$${Math.round(value / 1e6)}m`;
  return `$${Math.max(1, Math.round(value / 1e3))}k`;
}
