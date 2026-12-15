/**
 * Pure financial overlay math functions for Shorted charts and dashboards.
 * Zero React, zero DOM, zero external dependencies.
 *
 * Invariant: missing / non-finite observations remain `null` and are NEVER
 * coerced to zero. Outputs always preserve the input array length.
 *
 * Designed to share the exact pure-adapter contract with Paprika's chart-kit
 * (`SeriesTransformSpec`) so overlay transforms are serialisable in dashboard
 * JSON/YAML definitions.
 */
import { bollinger, ema, sma, type Bands, type Series } from "./chart-indicator-math";

export type NullableSeries = readonly (number | null | undefined)[];

export type OverlayTransformFn =
  | "raw"
  | "sma"
  | "ema"
  | "bollinger"
  | "zscore"
  | "roc_diff"
  | "roc_pct"
  | "drawdown"
  | "percentile"
  | "rebased";

export interface OverlayTransformSpec {
  fn: OverlayTransformFn;
  window?: number;
  k?: number;
  base?: number;
}

export interface OverlayTransformResult {
  line: Series;
  bands?: Bands;
  unitSuffix?: string;
}

const nulls = (n: number): Series => new Array<number | null>(n).fill(null);
const isFiniteNum = (v: number | null | undefined): v is number =>
  typeof v === "number" && Number.isFinite(v);

/** Rolling z-score: `(x - mean_n) / std_n`. Null when window incomplete or std === 0. */
export function zScore(values: NullableSeries, n: number): Series {
  const out = nulls(values.length);
  if (n < 2 || values.length < n) return out;
  for (let i = n - 1; i < values.length; i++) {
    const cur = values[i];
    if (!isFiniteNum(cur)) continue;
    let sum = 0;
    let valid = true;
    for (let j = i - n + 1; j <= i; j++) {
      const v = values[j];
      if (!isFiniteNum(v)) {
        valid = false;
        break;
      }
      sum += v;
    }
    if (!valid) continue;
    const mean = sum / n;
    let sq = 0;
    for (let j = i - n + 1; j <= i; j++) {
      const d = values[j]! - mean;
      sq += d * d;
    }
    const sd = Math.sqrt(sq / n);
    if (sd > 1e-12) {
      out[i] = (cur - mean) / sd;
    }
  }
  return out;
}

/**
 * N-period rate of change:
 * - `diff`: `x[i] - x[i - n]` (e.g. percentage-point short-interest velocity)
 * - `pct`:  `((x[i] - x[i - n]) / |x[i - n]|) * 100`
 */
export function rateOfChange(
  values: NullableSeries,
  n: number,
  mode: "diff" | "pct" = "diff",
): Series {
  const out = nulls(values.length);
  if (n < 1 || values.length <= n) return out;
  for (let i = n; i < values.length; i++) {
    const cur = values[i];
    const prev = values[i - n];
    if (!isFiniteNum(cur) || !isFiniteNum(prev)) continue;
    if (mode === "diff") {
      out[i] = cur - prev;
    } else if (Math.abs(prev) > 1e-12) {
      out[i] = ((cur - prev) / Math.abs(prev)) * 100;
    }
  }
  return out;
}

/**
 * Peak-to-trough drawdown % from running maximum: `((x - peak) / peak) * 100`.
 * Always `<= 0` for positive series; missing values stay `null` without resetting peak.
 */
export function drawdown(values: NullableSeries): Series {
  const out = nulls(values.length);
  let peak = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!isFiniteNum(v) || v <= 0) continue;
    if (v > peak) peak = v;
    if (peak > 0) {
      out[i] = ((v - peak) / peak) * 100;
    }
  }
  return out;
}

/**
 * Rolling N-period Pearson correlation in `[-1, 1]` between two aligned series
 * (e.g. stock price vs ASIC short interest). Any missing pair breaks that window.
 */
export function rollingCorrelation(
  a: NullableSeries,
  b: NullableSeries,
  n: number,
): Series {
  const len = Math.min(a.length, b.length);
  const out = nulls(len);
  if (n < 2 || len < n) return out;
  for (let i = n - 1; i < len; i++) {
    let sumA = 0;
    let sumB = 0;
    let valid = true;
    for (let j = i - n + 1; j <= i; j++) {
      const va = a[j];
      const vb = b[j];
      if (!isFiniteNum(va) || !isFiniteNum(vb)) {
        valid = false;
        break;
      }
      sumA += va;
      sumB += vb;
    }
    if (!valid) continue;
    const meanA = sumA / n;
    const meanB = sumB / n;
    let cov = 0;
    let varA = 0;
    let varB = 0;
    for (let j = i - n + 1; j <= i; j++) {
      const da = a[j]! - meanA;
      const db = b[j]! - meanB;
      cov += da * db;
      varA += da * da;
      varB += db * db;
    }
    const denom = Math.sqrt(varA * varB);
    if (denom > 1e-12) {
      out[i] = Math.max(-1, Math.min(1, cov / denom));
    }
  }
  return out;
}

/** Rebase a series to `base` (default 100) at its first finite non-zero point. */
export function normalizedIndex(values: NullableSeries, base = 100): Series {
  const out = nulls(values.length);
  let anchor: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!isFiniteNum(v)) continue;
    if (anchor === null) {
      if (Math.abs(v) <= 1e-12) continue;
      anchor = v;
    }
    out[i] = (v / anchor) * base;
  }
  return out;
}

/** Rolling N-period empirical percentile rank in `[0, 100]`. */
export function percentileRank(values: NullableSeries, n: number): Series {
  const out = nulls(values.length);
  if (n < 2 || values.length < n) return out;
  for (let i = n - 1; i < values.length; i++) {
    const cur = values[i];
    if (!isFiniteNum(cur)) continue;
    let countValid = 0;
    let countLessOrEq = 0;
    for (let j = i - n + 1; j <= i; j++) {
      const v = values[j];
      if (!isFiniteNum(v)) continue;
      countValid++;
      if (v <= cur) countLessOrEq++;
    }
    if (countValid >= Math.ceil(n * 0.75)) {
      out[i] = (countLessOrEq / countValid) * 100;
    }
  }
  return out;
}

/** Element-wise spread `a[i] - b[i]`. Missing inputs stay `null`. */
export function seriesSpread(a: NullableSeries, b: NullableSeries): Series {
  const len = Math.min(a.length, b.length);
  const out = nulls(len);
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    if (isFiniteNum(va) && isFiniteNum(vb)) {
      out[i] = va - vb;
    }
  }
  return out;
}

/** Element-wise ratio `a[i] / b[i]`. Missing inputs or zero denominator stay `null`. */
export function seriesRatio(a: NullableSeries, b: NullableSeries): Series {
  const len = Math.min(a.length, b.length);
  const out = nulls(len);
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    if (isFiniteNum(va) && isFiniteNum(vb) && Math.abs(vb) > 1e-12) {
      out[i] = va / vb;
    }
  }
  return out;
}

/**
 * Declarative overlay transform runner for dashboards & interactive demos.
 * Handles sparse gaps cleanly by running moving-window helpers only when finite
 * or preserving explicit `null` gaps in the output.
 */
export function applyOverlayTransform(
  values: NullableSeries,
  spec: OverlayTransformSpec,
): OverlayTransformResult {
  const finiteValues = values.map((v) => (isFiniteNum(v) ? v : NaN));
  const hasGaps = finiteValues.some((v) => Number.isNaN(v));

  switch (spec.fn) {
    case "raw":
      return { line: values.map((v) => (isFiniteNum(v) ? v : null)) };
    case "sma": {
      const n = spec.window ?? 10;
      if (!hasGaps) return { line: sma(finiteValues, n) };
      const out = nulls(values.length);
      for (let i = n - 1; i < values.length; i++) {
        let sum = 0;
        let ok = true;
        for (let j = i - n + 1; j <= i; j++) {
          const v = values[j];
          if (!isFiniteNum(v)) {
            ok = false;
            break;
          }
          sum += v;
        }
        if (ok) out[i] = sum / n;
      }
      return { line: out };
    }
    case "ema": {
      const n = spec.window ?? 10;
      if (!hasGaps) return { line: ema(finiteValues, n) };
      // Split on gaps so missing observations never bridge an EMA falsely.
      const out = nulls(values.length);
      let start = 0;
      while (start < values.length) {
        while (start < values.length && !isFiniteNum(values[start])) start++;
        let end = start;
        while (end < values.length && isFiniteNum(values[end])) end++;
        if (end - start >= n) {
          const seg = ema(finiteValues.slice(start, end), n);
          for (let i = 0; i < seg.length; i++) out[start + i] = seg[i]!;
        }
        start = end + 1;
      }
      return { line: out };
    }
    case "bollinger": {
      const n = spec.window ?? 12;
      const k = spec.k ?? 2;
      if (!hasGaps) {
        const b = bollinger(finiteValues, n, k);
        return { line: b.middle, bands: b };
      }
      const middle = nulls(values.length);
      const upper = nulls(values.length);
      const lower = nulls(values.length);
      for (let i = n - 1; i < values.length; i++) {
        let sum = 0;
        let ok = true;
        for (let j = i - n + 1; j <= i; j++) {
          const v = values[j];
          if (!isFiniteNum(v)) {
            ok = false;
            break;
          }
          sum += v;
        }
        if (!ok) continue;
        const m = sum / n;
        let sq = 0;
        for (let j = i - n + 1; j <= i; j++) {
          const d = values[j]! - m;
          sq += d * d;
        }
        const sd = Math.sqrt(sq / n);
        middle[i] = m;
        upper[i] = m + k * sd;
        lower[i] = m - k * sd;
      }
      return { line: middle, bands: { middle, upper, lower } };
    }
    case "zscore":
      return { line: zScore(values, spec.window ?? 12), unitSuffix: "σ" };
    case "roc_diff":
      return { line: rateOfChange(values, spec.window ?? 5, "diff"), unitSuffix: "pp" };
    case "roc_pct":
      return { line: rateOfChange(values, spec.window ?? 5, "pct"), unitSuffix: "%" };
    case "drawdown":
      return { line: drawdown(values), unitSuffix: "%" };
    case "percentile":
      return { line: percentileRank(values, spec.window ?? 20), unitSuffix: "th" };
    case "rebased":
      return { line: normalizedIndex(values, spec.base ?? 100), unitSuffix: "" };
  }
}
