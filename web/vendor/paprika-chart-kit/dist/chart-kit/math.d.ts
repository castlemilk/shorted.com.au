import type { Point } from "./sampling.js";
export type NullableSeries = readonly (number | null | undefined)[];
export type MathSeries = (number | null)[];
export interface BollingerBands {
    middle: MathSeries;
    upper: MathSeries;
    lower: MathSeries;
}
export type OverlayTransformFn = "raw" | "sma" | "ema" | "bollinger" | "zscore" | "roc_diff" | "roc_pct" | "drawdown" | "percentile" | "rebased";
export interface OverlayTransformSpec {
    fn: OverlayTransformFn;
    window?: number;
    k?: number;
    base?: number;
}
export interface OverlayTransformResult {
    line: MathSeries;
    bands?: BollingerBands;
    unitSuffix?: string;
}
export interface PointTransformResult {
    line: Point[];
    bands?: {
        middle: Point[];
        upper: Point[];
        lower: Point[];
    };
    unitSuffix?: string;
}
/** Simple moving average over window n. Any missing observation breaks that window. */
export declare function sma(values: NullableSeries, n: number): MathSeries;
/**
 * Exponential moving average seeded from the first n finite observations in each contiguous run.
 * Missing observations break the run so an EMA never bridges across a telemetry gap.
 */
export declare function ema(values: NullableSeries, n: number): MathSeries;
/** Bollinger bands (middle SMA plus/minus k population standard deviations) over window n. */
export declare function bollingerBands(values: NullableSeries, n: number, k?: number): BollingerBands;
/** Rolling z-score: (x - mean_n) / std_n. Null when the window is incomplete or flat. */
export declare function zScore(values: NullableSeries, n: number): MathSeries;
/**
 * N-period rate of change:
 * - diff: x[i] - x[i - n]
 * - pct: ((x[i] - x[i - n]) / |x[i - n]|) * 100
 */
export declare function rateOfChange(values: NullableSeries, n: number, mode?: "diff" | "pct"): MathSeries;
/**
 * Peak-to-trough drawdown % from running maximum: ((x - peak) / peak) * 100.
 * Always <= 0 for positive series; missing values stay null without resetting peak.
 */
export declare function drawdown(values: NullableSeries): MathSeries;
/** Rolling N-period Pearson correlation in [-1, 1] between two aligned series. */
export declare function rollingCorrelation(a: NullableSeries, b: NullableSeries, n: number): MathSeries;
/** Rebase a series to base (default 100) at its first finite non-zero observation. */
export declare function normalizedIndex(values: NullableSeries, base?: number): MathSeries;
/** Rolling N-period empirical percentile rank in [0, 100]. */
export declare function percentileRank(values: NullableSeries, n: number): MathSeries;
/** Element-wise spread a[i] - b[i]. Missing inputs stay null. */
export declare function seriesSpread(a: NullableSeries, b: NullableSeries): MathSeries;
/** Element-wise ratio a[i] / b[i]. Missing inputs or near-zero denominators stay null. */
export declare function seriesRatio(a: NullableSeries, b: NullableSeries): MathSeries;
/** Declarative overlay transform runner for dashboards and interactive chart tools. */
export declare function applyOverlayTransform(values: NullableSeries, spec: OverlayTransformSpec): OverlayTransformResult;
/** Apply an OverlayTransformSpec directly to timestamped chart-kit Point observations. */
export declare function transformPoints(points: readonly Point[], spec: OverlayTransformSpec): PointTransformResult;
