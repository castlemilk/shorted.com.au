"use client";

import { useMemo, useState } from "react";
import { formatDate } from "~/@/lib/fundamentals/format";
import { seriesColor } from "~/@/components/charts/chart-theme";
import { useStockChartData } from "~/@/components/charts/use-stock-chart-data";
import type {
  ChartSeriesSpec,
  SeriesIndicator,
} from "~/@/components/charts/types";
import type {
  StockPriceFeatures,
  StockStrategyFitRow,
} from "~/app/actions/getStockStrategyFit";
import {
  LEVEL_COLORS,
  defaultStrategyId,
  smaIndicator,
  strategyLevelSet,
} from "./strategy-levels";

/**
 * The period the Overview and Short interest chart panels open on, so a visitor
 * who came from one of them on that period has TanStack Query serve this from
 * cache.
 */
const PERIOD = "1y";
const SMA_COLORS: Record<number, string> = {
  50: LEVEL_COLORS.sma50,
  150: LEVEL_COLORS.sma150,
  200: LEVEL_COLORS.sma200,
};

export interface StrategyLevelsChartProps {
  stockCode: string;
  fits: StockStrategyFitRow[];
  priceFeatures: StockPriceFeatures | null;
  initialStrategyId?: string | null;
  /**
   * Hides the strategy toggle. The Signals tab's evidence panel is about the
   * page's strategy, so the chart draws `initialStrategyId` and offers no other.
   */
  hideSelector?: boolean;
  /**
   * Keeps the volume bars at a phone width. The Signals evidence panel is
   * narrow on every breakpoint, and the chart would otherwise drop its volume.
   */
  keepVolumeOnNarrow?: boolean;
  /** Tags the last close as a level (the Signals evidence panel). */
  tagLastClose?: boolean;
}

/**
 * What the levels chart draws and says for the selected strategy: shared by the
 * current chart and the uplift's, which differ only in how they draw it.
 */
export function useStrategyLevels({
  stockCode,
  fits,
  priceFeatures,
  initialStrategyId,
  tagLastClose = false,
}: Omit<StrategyLevelsChartProps, "hideSelector" | "keepVolumeOnNarrow">) {
  const [selected, setSelected] = useState<string | null>(
    () => initialStrategyId ?? defaultStrategyId(fits),
  );
  const { price, short, volume, anyLoading, isError } = useStockChartData(
    stockCode,
    PERIOD,
  );

  const fit = fits.find((f) => f.strategyId === selected) ?? null;
  const shortRuleDetail = fit?.rules.find(
    (r) => r.ruleId === "short_interest",
  )?.detail;
  const levelSet = useMemo(
    () =>
      strategyLevelSet(selected ?? "", priceFeatures, {
        shortRuleDetail,
        tagLastClose,
      }),
    [selected, priceFeatures, shortRuleDetail, tagLastClose],
  );

  // The levels are as at the picker's last refresh, while the prices are
  // fetched when the page is viewed, so the newest bar can post-date a level
  // and a level it has crossed would read as current. The date is added here,
  // not to strategyLevelSet().caption, which is the same whatever the date;
  // formatDate gives "" for a date that is not a real day, and then no line.
  const levelsAsAt = formatDate(priceFeatures?.asOf);
  const captionLines = levelsAsAt
    ? [...levelSet.caption, `Levels as at ${levelsAsAt}`]
    : levelSet.caption;

  const series = useMemo<ChartSeriesSpec[]>(() => {
    // Every level and band is a price on the left axis, so nothing is drawn
    // without the price series: the chart would place them against an axis it
    // holds no series for. The short series only ever rides beside it.
    if (!price.length) return [];
    const out: ChartSeriesSpec[] = [
      {
        id: `${stockCode}:price`,
        label: "Price",
        color: seriesColor("price"),
        axis: "left",
        kind: "area",
        points: price,
      },
    ];
    if (levelSet.showShortSeries && short.length) {
      out.push({
        id: `${stockCode}:short`,
        label: "Short %",
        color: seriesColor("short"),
        axis: "right",
        kind: "line",
        points: short,
        // Short interest is already a percentage: a change in it is points
        // ("+0.21 pp"), not a percent of a percent, and not market direction.
        measureMode: "absolute",
        measureUnit: "pp",
      });
    }
    return out;
  }, [price, short, levelSet.showShortSeries, stockCode]);

  // A moving-average LINE only for a window the loaded prices fill: never an
  // average over fewer points than its period (the warmup is a gap). The level
  // at the current value is drawn either way.
  const indicators = useMemo<SeriesIndicator[]>(() => {
    const out: SeriesIndicator[] = [];
    for (const period of levelSet.smaPeriods) {
      const values = smaIndicator(price, period);
      if (!values) continue;
      out.push({
        id: `sma${period}`,
        seriesId: `${stockCode}:price`,
        label: `SMA ${period}`,
        color: SMA_COLORS[period] ?? LEVEL_COLORS.range,
        values,
      });
    }
    return out;
  }, [levelSet.smaPeriods, price, stockCode]);

  return {
    selected,
    setSelected,
    levelSet,
    captionLines,
    series,
    indicators,
    price,
    short,
    volume,
    anyLoading,
    isError,
  };
}
