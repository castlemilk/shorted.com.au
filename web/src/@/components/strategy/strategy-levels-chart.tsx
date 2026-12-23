"use client";

import { cn } from "~/@/lib/utils";
import { StockChart } from "~/@/components/charts/StockChart";
import { priceFmt, shortFmt } from "~/@/components/charts/chart-views";
import { useStrategyLevels, type StrategyLevelsChartProps } from "./use-strategy-levels";

// The Strategy tab's chart: the price series with the levels the selected
// strategy's evaluator read, drawn by the shared StockChart. What each
// strategy draws is decided in strategy-levels.ts; this island fetches the
// prices, holds the selection and hands the chart its series.

export type { StrategyLevelsChartProps } from "./use-strategy-levels";

export function StrategyLevelsChart({
  stockCode,
  fits,
  priceFeatures,
  initialStrategyId,
  hideSelector = false,
  keepVolumeOnNarrow = false,
  tagLastClose = false,
}: StrategyLevelsChartProps) {
  const {
    selected,
    setSelected,
    levelSet,
    captionLines,
    series,
    indicators,
    volume,
    anyLoading,
    isError,
  } = useStrategyLevels({ stockCode, fits, priceFeatures, initialStrategyId, tagLastClose });

  return (
    <div className="flex flex-col gap-3" data-strategy-chart={selected ?? ""}>
      {hideSelector ? null : (
        <div
          className="flex flex-wrap items-center gap-1 rounded-md border p-0.5"
          role="group"
          aria-label="Strategy levels"
        >
          {fits.map((f) => (
            <button
              key={f.strategyId}
              type="button"
              onClick={() => setSelected(f.strategyId)}
              aria-pressed={selected === f.strategyId}
              className={cn(
                "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                selected === f.strategyId
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              {f.strategyName}
            </button>
          ))}
        </div>
      )}

      {isError ? (
        <div className="flex h-[360px] items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
          Unable to load price data.
        </div>
      ) : series.length ? (
        <StockChart
          series={series}
          volume={volume}
          indicators={indicators}
          levels={levelSet.levels}
          bands={levelSet.bands}
          markers={levelSet.markers}
          leftAxis={{ side: "left", format: priceFmt }}
          rightAxis={
            levelSet.showShortSeries
              ? { side: "right", format: shortFmt }
              : undefined
          }
          height={360}
          showBrush={false}
          keepVolumeOnNarrow={keepVolumeOnNarrow}
        />
      ) : anyLoading ? (
        <div
          role="status"
          aria-label="Loading chart"
          className="h-[360px] animate-pulse rounded-lg bg-muted/40"
        />
      ) : (
        <div className="flex h-[360px] items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
          No price data for {stockCode}.
        </div>
      )}

      {captionLines.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {captionLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default StrategyLevelsChart;
