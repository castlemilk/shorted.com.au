/**
 * Pure financial overlay math functions for Shorted charts and dashboards.
 * Backed directly by `@paprika/chart-kit/math` (built from paprikacd/paprika
 * `ui/packages/insights/src/chart-kit/math.ts`) so Shorted and Paprika Insights
 * execute the exact same gap-safe overlay transform semantics.
 */
export {
  applyOverlayTransform,
  bollingerBands,
  drawdown,
  ema,
  normalizedIndex,
  percentileRank,
  rateOfChange,
  rollingCorrelation,
  seriesRatio,
  seriesSpread,
  sma,
  transformPoints,
  zScore,
  type BollingerBands,
  type MathSeries,
  type NullableSeries,
  type OverlayTransformFn,
  type OverlayTransformResult,
  type OverlayTransformSpec,
  type PointTransformResult,
} from "@paprika/chart-kit/math";
