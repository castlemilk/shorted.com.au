/** What a chart of dated figures needs before it is drawn. Plain functions, tested alone. */

export interface TimePoint {
  /** Milliseconds, UTC. */
  t: number;
  value: number;
}

export interface TimeLine {
  name: string;
  points: readonly TimePoint[];
}

const YEAR = 365.25 * 86_400_000;

export type SpanKey = "5y" | "10y" | "max";

/** The spans worth offering for lines this long: none when five years would hide nothing. */
export function spansFor(lines: readonly TimeLine[]): SpanKey[] {
  const [from, to] = timeSpan(lines) ?? [0, 0];
  const years = (to - from) / YEAR;
  if (years < 6) return [];
  return years < 12 ? ["5y", "max"] : ["5y", "10y", "max"];
}

export function timeSpan(lines: readonly TimeLine[]): [number, number] | null {
  let from = Infinity;
  let to = -Infinity;
  for (const { points } of lines) {
    for (const { t } of points) {
      if (t < from) from = t;
      if (t > to) to = t;
    }
  }
  return from <= to ? [from, to] : null;
}

/** The part of each line inside the span, measured back from the newest figure of all. */
export function inSpan(lines: readonly TimeLine[], span: SpanKey): TimeLine[] {
  const range = timeSpan(lines);
  if (!range || span === "max") return [...lines];
  const from = range[1] - (span === "5y" ? 5 : 10) * YEAR - 86_400_000;
  return lines.map((line) => ({ ...line, points: line.points.filter(({ t }) => t >= from) }));
}

/** Every date any line has a figure for, in order. */
export function allDates(lines: readonly TimeLine[]): number[] {
  return [...new Set(lines.flatMap(({ points }) => points.map(({ t }) => t)))].sort((a, b) => a - b);
}

/** The place in `dates` nearest to `t`. */
export function nearestDate(dates: readonly number[], t: number): number {
  let best = 0;
  dates.forEach((date, index) => {
    if (Math.abs(date - t) < Math.abs((dates[best] ?? 0) - t)) best = index;
  });
  return best;
}
