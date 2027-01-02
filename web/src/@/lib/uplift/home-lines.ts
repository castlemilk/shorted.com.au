import type { HomeRow, PackedSeries } from "./home-shorts";

/**
 * The lines in the home page's list. Every one is drawn to the same scale, in percent of its own
 * box, so the server can draw it before the width of the screen is known.
 */
export interface LineShape {
  /** Along the line, 0 to 100, by date. */
  xs: number[];
  /** Down the box, 0 to 100. */
  ys: number[];
  top: number;
  bottom: number;
  /** Which points are the high and the low. */
  high: number;
  low: number;
}

/** Room above and under a line for the rings on it, and the least height a line may have. */
const EDGE = 8;
const LEAST = 22;

/** The widest swing in the list: the one that takes the whole height. */
export function widest(rows: readonly HomeRow[]): number {
  return Math.max(0, ...rows.map(({ high, low }) => high - low));
}

/**
 * Heights follow the square root of the swing: a bigger swing always stands taller, and a small
 * one can still be read beside it.
 */
export function shapeOf({ series }: HomeRow, span: number): LineShape | null {
  const { days, values } = series;
  const last = values.length - 1;
  if (last < 1) return null;
  let high = 0;
  let low = 0;
  values.forEach((value, index) => {
    if (value > values[high]!) high = index;
    if (value < values[low]!) low = index;
  });
  const swing = values[high]! - values[low]!;
  const room = 100 - EDGE * 2;
  const height = Math.max(LEAST, room * Math.sqrt(span > 0 ? Math.min(1, swing / span) : 0));
  const top = round(EDGE + (room - height) / 2);
  const length = days[last]! - days[0]! || 1;
  return {
    xs: days.map((day) => round(((day - days[0]!) / length) * 100)),
    ys: values.map((value) =>
      round(top + height * (swing ? 1 - (value - values[low]!) / swing : 0.5)),
    ),
    top,
    bottom: round(top + height),
    high,
    low,
  };
}

const round = (value: number) => Math.round(value * 10) / 10;

export function linePath(xs: readonly number[], ys: readonly number[]): string {
  return xs.map((x, index) => `${index ? "L" : "M"}${x} ${ys[index]}`).join("");
}

/** A line that stands alone: it takes the whole height of its box. Spaced by day where days are given. */
export function lineUp(values: readonly number[], days?: readonly number[]) {
  const last = values.length - 1;
  const [most, least] = [Math.max(...values), Math.min(...values)];
  const place = (index: number) =>
    days && days[last]! > days[0]! ? (days[index]! - days[0]!) / (days[last]! - days[0]!) : index / (last || 1);
  return {
    xs: values.map((_, index) => round(place(index) * 100)),
    ys: values.map((value) => (most > least ? round((1 - (value - least) / (most - least)) * 100) : 50)),
    high: values.indexOf(most),
    low: values.indexOf(least),
  };
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** A name past this, in percent, would leave the chart. */
const LAST_NAME = 93;

/** Each month that starts inside a series, and how far along it does, in percent. */
export function monthStarts({ start, days }: PackedSeries): { name: string; x: number }[] {
  const reach = days.at(-1)! - days[0]!;
  const first = new Date(Date.parse(start) + days[0]! * DAY);
  const starts: { name: string; x: number }[] = [];
  for (let month = first.getUTCDate() === 1 ? 0 : 1; ; month++) {
    const at = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + month, 1));
    const x = ((at.getTime() - first.getTime()) / DAY / reach) * 100;
    if (!(x <= LAST_NAME)) return starts;
    starts.push({ name: MONTHS[at.getUTCMonth()]!, x: round(x) });
  }
}

/** The height of a line at each of `xs`, for one line to bend into another. */
export function heightsAt(shape: Pick<LineShape, "xs" | "ys">, xs: readonly number[]): number[] {
  let at = 0;
  return xs.map((x) => {
    while (at < shape.xs.length - 2 && shape.xs[at + 1]! < x) at += 1;
    const [x0, x1] = [shape.xs[at]!, shape.xs[at + 1]!];
    const [y0, y1] = [shape.ys[at]!, shape.ys[at + 1]!];
    const share = x1 > x0 ? Math.max(0, Math.min(1, (x - x0) / (x1 - x0))) : 1;
    return y0 + (y1 - y0) * share;
  });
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

/** Whether the lines go back more than a year, so that a day and a month could be two days. */
export function overAYear(rows: readonly HomeRow[]): boolean {
  return rows.some(({ series }) => (series.days.at(-1) ?? 0) > 366);
}

/** `2100000000` as `$2.1b`. */
export function dollars(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}b`;
  if (value >= 1e6) return `$${Math.round(value / 1e6)}m`;
  return `$${Math.max(1, Math.round(value / 1e3))}k`;
}
