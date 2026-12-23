/**
 * The geometry of a sparkline, shared by the server `Sparkline` and the
 * client `SparklineLive` so the two always draw the same line. Pure: no React,
 * no DOM, safe on the server.
 *
 * Ported from the design's Sparkline: a missing value is a gap in the line,
 * never an invented point; fewer than two values is "not enough data"; the
 * curve is monotone (it never overshoots a high or a low); coordinates carry at
 * most one decimal place, because a page can draw a hundred of these.
 */

import { directionOf } from "@/lib/format-figures";

/** The tone a caller asks for. "trend" colours by the short rule, "trend-price" by the price rule. */
export type SparklineTone = "coral" | "trend" | "trend-price" | "gain" | "loss" | "info" | "muted";
/** The tone the line is actually drawn in, once a trend is decided. */
export type SparkInk = "coral" | "gain" | "loss" | "info" | "muted";

export function isPoint(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function firstPoint(data: readonly (number | null)[]): number {
  for (let i = 0; i < data.length; i++) if (isPoint(data[i])) return i;
  return -1;
}

export function lastPoint(data: readonly (number | null)[]): number {
  for (let i = data.length - 1; i >= 0; i--) if (isPoint(data[i])) return i;
  return -1;
}

/** A coordinate with at most one decimal place and no trailing ".0": 12, 12.5, -3.2. */
export function coord(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return String(rounded === 0 ? 0 : rounded);
}

/** A monotone cubic path through the points (Fritsch-Carlson), the design's "monotone" curve. */
export function monotonePath(points: readonly (readonly [number, number])[]): string {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) return `M${coord(points[0]![0])},${coord(points[0]![1])}`;
  const dx: number[] = [];
  const slope: number[] = [];
  const tangent: number[] = Array.from({ length: n }, () => 0);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1]![0] - points[i]![0];
    const dy = points[i + 1]![1] - points[i]![1];
    slope[i] = dx[i] === 0 ? 0 : dy / dx[i]!;
  }
  tangent[0] = slope[0]!;
  tangent[n - 1] = slope[n - 2]!;
  for (let i = 1; i < n - 1; i++) {
    tangent[i] = slope[i - 1]! * slope[i]! <= 0 ? 0 : (slope[i - 1]! + slope[i]!) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const a = tangent[i]! / slope[i]!;
    const b = tangent[i + 1]! / slope[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      tangent[i] = k * a * slope[i]!;
      tangent[i + 1] = k * b * slope[i]!;
    }
  }
  let d = `M${coord(points[0]![0])},${coord(points[0]![1])}`;
  for (let i = 0; i < n - 1; i++) {
    const third = dx[i]! / 3;
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    d +=
      `C${coord(x0 + third)},${coord(y0 + tangent[i]! * third)} ` +
      `${coord(x1 - third)},${coord(y1 - tangent[i + 1]! * third)} ` +
      `${coord(x1)},${coord(y1)}`;
  }
  return d;
}

/**
 * Decide the ink. A trend compares the first and last values present, at two
 * decimals as displayed: rising short interest is `loss`, falling is `gain`;
 * "trend-price" reverses that; a change that rounds to zero is `muted`.
 */
export function resolveSparkInk(tone: SparklineTone, data: readonly (number | null)[]): SparkInk {
  if (tone !== "trend" && tone !== "trend-price") return tone;
  const a = firstPoint(data);
  const b = lastPoint(data);
  if (a < 0 || a === b) return "muted";
  const direction = directionOf(data[b]! - data[a]!, 2);
  if (direction === "flat") return "muted";
  const rising = direction === "up";
  return rising === (tone === "trend") ? "loss" : "gain";
}

export interface SparkMarker {
  kind: "hi" | "lo";
  index: number;
  x: number;
  y: number;
  value: number;
}

export interface SparkGeometry {
  width: number;
  height: number;
  /** The index of the first and last values present. */
  first: number;
  last: number;
  low: number;
  high: number;
  /** The line's path. With gaps it is straight segments, one per unbroken run. */
  line: string;
  /** The filled area under the line, closed to the bottom edge. */
  area: string;
  /** Whether a missing value sits between the first and last values. */
  gaps: boolean;
  /**
   * Values with a gap on both sides. A path cannot draw a lone point, so the
   * caller marks each with a small dot: a real value, shown, not invented.
   * The last value is never here (the end dot marks it).
   */
  isolated: { x: number; y: number }[];
  /** The low and high markers, except where one is the last point (the end dot marks that). */
  markers: SparkMarker[];
  end: { x: number; y: number; value: number };
  x: (index: number) => number;
  y: (value: number) => number;
}

/**
 * Lay the values out in a width x height box. Returns null when there are
 * fewer than two values present: the caller draws "not enough data".
 */
export function sparkGeometry(
  data: readonly (number | null)[],
  width: number,
  height: number,
  withMarkers = false,
): SparkGeometry | null {
  const n = data.length;
  const first = firstPoint(data);
  const last = lastPoint(data);
  if (first < 0 || first === last) return null;

  let low = Infinity;
  let high = -Infinity;
  let gaps = false;
  let lowIndex = first;
  let highIndex = first;
  for (let i = first; i <= last; i++) {
    const v = data[i];
    if (!isPoint(v)) {
      gaps = true;
      continue;
    }
    if (v < low) {
      low = v;
      lowIndex = i;
    }
    if (v > high) {
      high = v;
      highIndex = i;
    }
  }
  const span = high - low || 1;
  const pad = withMarkers ? 4 : 2;
  const x = (i: number) => 1 + (i * (width - 2)) / Math.max(n - 1, 1);
  const y = (v: number) => pad + (height - 2 * pad) * (1 - (v - low) / span);
  const bottom = coord(height);

  let line = "";
  let area = "";
  const isolated: { x: number; y: number }[] = [];
  if (!gaps) {
    const points: [number, number][] = [];
    for (let i = first; i <= last; i++) points.push([x(i), y(data[i]!)]);
    line = monotonePath(points);
    area = `${line}L${coord(points[points.length - 1]![0])},${bottom}L${coord(points[0]![0])},${bottom}Z`;
  } else {
    let pen = false;
    let run: number[] = [];
    const closeRun = () => {
      if (run.length === 1 && run[0] !== last) {
        isolated.push({ x: x(run[0]!), y: y(data[run[0]!]!) });
      }
      if (run.length > 1) {
        area += `M${run.map((i) => `${coord(x(i))},${coord(y(data[i]!))}`).join("L")}`;
        area += `L${coord(x(run[run.length - 1]!))},${bottom}L${coord(x(run[0]!))},${bottom}Z`;
      }
      run = [];
    };
    for (let i = first; i <= last; i++) {
      const v = data[i];
      if (!isPoint(v)) {
        pen = false;
        closeRun();
        continue;
      }
      line += `${pen ? "L" : "M"}${coord(x(i))},${coord(y(v))}`;
      pen = true;
      run.push(i);
    }
    closeRun();
  }

  const markers: SparkMarker[] = [];
  if (withMarkers) {
    for (const [kind, index] of [
      ["hi", highIndex],
      ["lo", lowIndex],
    ] as const) {
      if (index === last) continue;
      if (kind === "lo" && index === highIndex) continue;
      markers.push({ kind, index, x: x(index), y: y(data[index]!), value: data[index]! });
    }
  }

  return {
    width,
    height,
    first,
    last,
    low,
    high,
    line,
    area,
    gaps,
    isolated,
    markers,
    end: { x: x(last), y: y(data[last]!), value: data[last]! },
    x,
    y,
  };
}

/** The accessible name the design builds: the label, then low, high and latest when markers show. */
export function sparkLabel(label: string, geometry: SparkGeometry | null, withMarkers = false): string {
  if (!geometry) return `${label}, not enough data`;
  if (!withMarkers) return label;
  return `${label}, low ${geometry.low.toFixed(2)}, high ${geometry.high.toFixed(2)}, latest ${geometry.end.value.toFixed(2)}`;
}

/**
 * The value under a pointer at `fraction` (0 to 1) of the drawn width: the
 * nearest index, clamped to the line, stepping back over a gap to the value
 * before it. -1 when there is nothing to read.
 */
export function indexAtFraction(
  data: readonly (number | null)[],
  geometry: SparkGeometry,
  fraction: number,
): number {
  const n = data.length;
  const px = fraction * geometry.width;
  let i = Math.round(((px - 1) / (geometry.width - 2)) * Math.max(n - 1, 1));
  i = Math.max(geometry.first, Math.min(geometry.last, i));
  while (i > geometry.first && !isPoint(data[i])) i--;
  return isPoint(data[i]) ? i : -1;
}
