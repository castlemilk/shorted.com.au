import type { Point } from "@paprika/chart-kit";
import { rollingCorrelation } from "@paprika/chart-kit/math";
import {
  alignSeries,
  formatMetricValue,
  summarizeSeries,
  type SeriesSummary,
} from "@paprika/chart-kit/metrics";

export interface WidgetSignalSummary {
  shortSummary: SeriesSummary;
  priceSummary: SeriesSummary | null;
  /** Latest 20-session Pearson correlation in [-1, 1] computed client-side via alignSeries + rollingCorrelation. */
  priceShortCorrelation: number | null;
  alignedPairCount: number;
  formatted: {
    latestShort: string;
    shortPeriodDelta: string;
    coverage: string;
    correlation: string;
  };
}

const MAX_ALIGN_GAP_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Compute truthful series coverage, period delta, and client-side Price↔Short
 * correlation without firing an extra correlation API round-trip.
 */
export function computeWidgetSignalSummary(
  shortPoints: readonly Point[],
  pricePoints: readonly Point[] = [],
  correlationWindow = 20,
): WidgetSignalSummary {
  const shortSummary = summarizeSeries(shortPoints);
  const priceSummary =
    pricePoints.length > 0 ? summarizeSeries(pricePoints) : null;

  const periodDelta =
    shortSummary.latest !== null && shortSummary.first !== null
      ? shortSummary.latest - shortSummary.first
      : null;

  let priceShortCorrelation: number | null = null;
  let alignedPairCount = 0;

  if (shortPoints.length >= 2 && pricePoints.length >= 2) {
    const aligned = alignSeries(pricePoints, shortPoints, {
      maxGapMs: MAX_ALIGN_GAP_MS,
    });
    const pairedPrice: (number | null)[] = [];
    const pairedShort: (number | null)[] = [];
    for (const row of aligned) {
      if (row.primary !== null && row.secondary !== null) {
        alignedPairCount++;
      }
      pairedPrice.push(row.primary);
      pairedShort.push(row.secondary);
    }

    const effectiveWindow = Math.min(correlationWindow, alignedPairCount);
    if (effectiveWindow >= 4) {
      const corrSeries = rollingCorrelation(
        pairedPrice,
        pairedShort,
        effectiveWindow,
      );
      for (let i = corrSeries.length - 1; i >= 0; i--) {
        const v = corrSeries[i];
        if (v !== null && v !== undefined && Number.isFinite(v)) {
          priceShortCorrelation = v;
          break;
        }
      }
    }
  }

  return {
    shortSummary,
    priceSummary,
    priceShortCorrelation,
    alignedPairCount,
    formatted: {
      latestShort: formatMetricValue(shortSummary.latest, "percent", {
        decimals: 2,
      }),
      shortPeriodDelta: formatMetricValue(periodDelta, "pp", {
        decimals: 2,
        signed: true,
      }),
      coverage:
        shortSummary.observedCount > 0
          ? formatMetricValue(shortSummary.coverageRatio * 100, "percent", {
              decimals: 0,
            })
          : "—",
      correlation:
        priceShortCorrelation !== null
          ? `${priceShortCorrelation >= 0 ? "+" : ""}${priceShortCorrelation.toFixed(2)}r`
          : "—",
    },
  };
}
