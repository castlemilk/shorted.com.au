import type { Point } from "./sampling.js";
export interface SeriesSummary {
    latest: number | null;
    previous: number | null;
    first: number | null;
    min: number | null;
    max: number | null;
    mean: number | null;
    stdDev: number | null;
    deltaAbs: number | null;
    deltaPct: number | null;
    observedCount: number;
    missingCount: number;
    coverageRatio: number;
}
export interface AlignedPoint {
    timestamp: number;
    primary: number | null;
    secondary: number | null;
}
export interface NiceDomain {
    min: number;
    max: number;
    step: number;
    ticks: number[];
}
export type MetricUnit = "number" | "percent" | "pp" | "currency" | "sigma" | "ratio" | "bps" | "compact";
/**
 * Summarize a series truthfully. Empty or all-null inputs produce null statistics
 * and coverageRatio 0 rather than fabricating zeros.
 */
export declare function summarizeSeries(input: readonly (Point | number | null | undefined)[]): SeriesSummary;
/**
 * As-of align a secondary time series onto a primary series' timestamps.
 * Never looks into the future and never carries forward past maxGapMs (default 0 = exact timestamp match).
 */
export declare function alignSeries(primary: readonly Point[], secondary: readonly Point[], options?: {
    maxGapMs?: number;
}): AlignedPoint[];
/** Compute clean 1/2/2.5/5 * 10^n axis ticks and padded domain bounds. */
export declare function niceDomain(values: readonly (number | null | undefined)[], options?: {
    tickCount?: number;
    includeZero?: boolean;
    padRatio?: number;
}): NiceDomain;
/** Format a numeric metric with unit semantics; missing values render as an em dash. */
export declare function formatMetricValue(value: number | null | undefined, unit?: MetricUnit, options?: {
    decimals?: number;
    signed?: boolean;
    currencySymbol?: string;
}): string;
