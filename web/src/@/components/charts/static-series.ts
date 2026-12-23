/**
 * Pure geometry for charts drawn once on the server as static SVG (the home
 * page's price and short interest panel): series on a shared index axis with
 * null values as gaps, pane scales and date ticks.
 *
 * No React, no DOM. The value-range and tick helpers are the share card's
 * (`@/lib/og/chart-image`), re-exported so both draw the same axes.
 */
import { niceTicks, valueDomain, type Domain } from "~/@/lib/og/chart-image";

export { niceTicks, valueDomain, type Domain };

export type Series = readonly (number | null | undefined)[];

const has = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** The finite values of a series, in order. */
export function finiteValues(values: Series): number[] {
  return values.filter(has);
}

/** Index of the first and last finite value, or -1 when there is none. */
export function firstIndex(values: Series): number {
  return values.findIndex(has);
}
export function lastIndex(values: Series): number {
  for (let i = values.length - 1; i >= 0; i--) if (has(values[i])) return i;
  return -1;
}

/** Runs of consecutive finite values as inclusive [start, end] index pairs. */
export function runs(values: Series): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= values.length; i++) {
    const ok = i < values.length && has(values[i]);
    if (ok && start < 0) start = i;
    if (!ok && start >= 0) {
      out.push([start, i - 1]);
      start = -1;
    }
  }
  return out;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * An SVG path through a series, broken at every missing value. A value with
 * no neighbour is drawn as a dot (a zero-length segment that a round cap
 * makes visible), so a lone report is not lost.
 */
export function gapLinePath(values: Series, x: (i: number) => number, y: (v: number) => number): string {
  return runs(values)
    .map(([s, e]) => {
      if (s === e) {
        const px = r1(x(s));
        const py = r1(y(values[s]!));
        return `M${px},${py}L${r1(px + 0.01)},${py}`;
      }
      let d = "";
      for (let i = s; i <= e; i++) d += `${i === s ? "M" : "L"}${r1(x(i))},${r1(y(values[i]!))}`;
      return d;
    })
    .join("");
}

/** The same runs closed down to `baseline`, for a filled area. A lone value has no area. */
export function gapAreaPath(
  values: Series,
  x: (i: number) => number,
  y: (v: number) => number,
  baseline: number,
): string {
  const b = r1(baseline);
  return runs(values)
    .filter(([s, e]) => e > s)
    .map(([s, e]) => {
      let d = "";
      for (let i = s; i <= e; i++) d += `${i === s ? "M" : "L"}${r1(x(i))},${r1(y(values[i]!))}`;
      return `${d}L${r1(x(e))},${b}L${r1(x(s))},${b}Z`;
    })
    .join("");
}

/** The centre of slot `i` of `n` across a width: one slot per session, so a bar and a line point share an x. */
export function slotX(n: number, width: number): (i: number) => number {
  return (i) => (n > 0 ? ((i + 0.5) * width) / n : width / 2);
}

/** A linear scale from a domain onto a pane from `top` (the domain's max) to `top + height` (its min). */
export function paneScale(domain: Domain, top: number, height: number): (v: number) => number {
  const span = domain.max - domain.min || 1;
  return (v) => top + height - ((v - domain.min) / span) * height;
}

/**
 * Indices to label on a date axis: the first and last, and evenly spaced ones
 * between, at most `count` in all and never the same index twice.
 */
export function dateTickIndices(n: number, count: number): number[] {
  if (n <= 0 || count <= 0) return [];
  if (n === 1 || count === 1) return [n - 1];
  const k = Math.min(count, n);
  const out = new Set<number>();
  for (let j = 0; j < k; j++) out.add(Math.round((j * (n - 1)) / (k - 1)));
  return [...out].sort((a, b) => a - b);
}
