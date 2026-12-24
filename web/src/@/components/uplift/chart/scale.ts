/** Scales, ticks and paths for the stacked chart. Plain functions, so they are tested alone. */
import type { ChartPoint } from "~/@/components/charts/types";

const DAY = 86_400_000;

/** Round tick values inside [low, high], about `count` of them. */
export function niceTicks(low: number, high: number, count: number): number[] {
  if (!(high > low)) return [];
  const raw = (high - low) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * magnitude >= raw)! * magnitude;
  const out: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high + step * 1e-6; v += step) {
    out.push(Number(v.toPrecision(12)));
  }
  return out;
}

/** Decimals that tell a set of ticks apart: 12.5 and 15 need one, 10 and 20 none. */
export function tickDecimals(ticks: readonly number[]): number {
  for (let decimals = 0; decimals < 4; decimals++) {
    if (ticks.every((t) => Math.abs(Number(t.toFixed(decimals)) - t) < 1e-9)) return decimals;
  }
  return 4;
}

const partsIn = new Intl.DateTimeFormat("en-AU", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

export interface TimeTick {
  t: number;
  text: string;
}

/**
 * Dates under the plot: days on a short span, months on a year, years on a decade. The first
 * tick of a year reads as the year. Ticks closer than `gap` px are thinned evenly.
 */
export function timeTicks(
  from: number,
  to: number,
  x: (t: number) => number,
  gap: number,
): TimeTick[] {
  const span = (to - from) / DAY;
  if (!(span > 0)) return [];
  const ticks: TimeTick[] = [];
  const label = (t: number, kind: "day" | "month" | "year") => {
    const parts = Object.fromEntries(partsIn.formatToParts(t).map((p) => [p.type, p.value]));
    if (kind === "year") return parts.year ?? "";
    return kind === "month" ? (parts.month ?? "") : `${parts.day} ${parts.month}`;
  };
  if (span <= 75) {
    const step = span <= 16 ? 2 : span <= 40 ? 7 : 14;
    for (let t = Math.ceil(from / DAY) * DAY; t <= to; t += step * DAY) {
      ticks.push({ t, text: label(t, "day") });
    }
  } else {
    const first = new Date(from);
    const every = span <= 420 ? 1 : span <= 1200 ? 3 : 12;
    let year = first.getUTCFullYear();
    let month = Math.ceil((first.getUTCMonth() + 1) / every) * every;
    for (;;) {
      const t = Date.UTC(year, month, 1);
      if (t > to) break;
      if (t >= from) ticks.push({ t, text: label(t, new Date(t).getUTCMonth() ? "month" : "year") });
      month += every;
      if (month > 240) {
        year += Math.floor(month / 12);
        month %= 12;
      }
    }
  }
  const [a, b] = ticks;
  if (!a || !b) return ticks;
  const every = Math.max(1, Math.ceil(gap / Math.max(1, Math.abs(x(b.t) - x(a.t)))));
  return ticks.filter((_, i) => i % every === 0);
}

/** Index of the last point at or before `t`, or -1. `slack` forgives a different hour. */
export function lastAtOrBefore(points: readonly ChartPoint[], t: number, slack = DAY / 2): number {
  let low = 0;
  let high = points.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (points[mid]!.t <= t + slack) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}

/** Index of the point nearest `t`. -1 only for an empty list. */
export function nearest(points: readonly ChartPoint[], t: number): number {
  const before = lastAtOrBefore(points, t, 0);
  const after = points[before + 1];
  if (before < 0) return after ? 0 : -1;
  return after && after.t - t < t - points[before]!.t ? before + 1 : before;
}

/** First and last index whose time falls inside [from, to]; null when none does. */
export function indexRange(
  points: readonly ChartPoint[],
  from: number,
  to: number,
): [number, number] | null {
  const last = lastAtOrBefore(points, to, 0);
  let first = lastAtOrBefore(points, from, 0);
  if (first < 0 || points[first]!.t < from) first += 1;
  return last >= first ? [first, last] : null;
}

const n1 = (v: number) => v.toFixed(1);

/** A line through the values that are there; a null lifts the pen. */
export function linePath(
  values: readonly (number | null | undefined)[],
  [first, last]: readonly [number, number],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let d = "";
  let pen = false;
  for (let i = first; i <= last; i++) {
    const value = values[i];
    if (value == null || !Number.isFinite(value)) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${n1(x(i))} ${n1(y(value))}`;
    pen = true;
  }
  return d;
}

/** The area between two edges, one closed shape per unbroken run. */
export function areaPath(
  top: readonly (number | null | undefined)[],
  bottom: number | readonly (number | null | undefined)[],
  [first, last]: readonly [number, number],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  const floor = (i: number) => (typeof bottom === "number" ? bottom : bottom[i]);
  let out = "";
  let run: [number, number, number][] = [];
  const close = () => {
    if (run.length > 1) {
      const over = run.map(([px, high]) => `${n1(px)} ${n1(high)}`).join("L");
      const back = [...run].reverse().map(([px, , low]) => `${n1(px)} ${n1(low)}`).join("L");
      out += `M${over}L${back}Z`;
    }
    run = [];
  };
  for (let i = first; i <= last; i++) {
    const high = top[i];
    const low = floor(i);
    if (high == null || low == null) close();
    else run.push([x(i), y(high), y(low)]);
  }
  close();
  return out;
}

/** The lowest and highest of several lists over their own index ranges. */
export function extent(
  lists: readonly { values: readonly (number | null | undefined)[]; range: readonly [number, number] }[],
): [number, number] | null {
  let low = Infinity;
  let high = -Infinity;
  for (const { values, range } of lists) {
    for (let i = range[0]; i <= range[1]; i++) {
      const value = values[i];
      if (value == null || !Number.isFinite(value)) continue;
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  return low <= high ? [low, high] : null;
}

/**
 * The top of the volume scale. One huge day must not flatten the rest: past 2.5 times the
 * 98th percentile the bar is cut and its size is written beside it.
 */
export function volumeCap(values: readonly number[]): number {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  const most = sorted.at(-1);
  if (most === undefined) return 1;
  const usual = sorted[Math.floor((sorted.length - 1) * 0.98)] ?? most;
  return most > usual * 2.5 ? usual * 1.25 : most;
}
