"use client";

import {
  useStrategyLevels,
  type StrategyLevelsChartProps,
} from "~/@/components/strategy/use-strategy-levels";
import { cx } from "../format";
import { StackedChart } from "./stacked-chart";

/** The price with the levels a strategy reads, on the stacked panes. */
export function UpliftStrategyLevelsChart({
  stockCode,
  fits,
  hideSelector = false,
  ...rest
}: StrategyLevelsChartProps) {
  const {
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
  } = useStrategyLevels({ stockCode, fits, ...rest });
  const chosen = fits.find((fit) => fit.strategyId === selected);

  return (
    <div className="sh-scp" data-strategy-chart={selected ?? ""}>
      {!hideSelector && (
        <div className="sh-seg sh-seg--wrap" role="group" aria-label="Strategy levels">
          {fits.map((fit) => (
            <button
              key={fit.strategyId}
              type="button"
              aria-pressed={fit.strategyId === selected}
              className={cx("sh-seg-opt", fit.strategyId === selected && "is-active")}
              onClick={() => setSelected(fit.strategyId)}
            >
              {fit.strategyName}
            </button>
          ))}
        </div>
      )}
      <div className="sh-scp-plot">
        {isError ? (
          <p className="sh-scp-empty">The prices did not load. Try again in a minute.</p>
        ) : series.length > 0 ? (
          <StackedChart
            code={stockCode}
            label={`${stockCode} price over the past year with the levels ${chosen?.strategyName ?? "the strategy"} reads.`}
            price={price}
            short={levelSet.showShortSeries ? short : NO_POINTS}
            volume={volume}
            indicators={indicators}
            levels={levelSet.levels}
            bands={levelSet.bands}
            markers={levelSet.markers}
          />
        ) : anyLoading ? (
          <span className="sh-pending sh-scp-wait" role="status" aria-label="Loading chart" />
        ) : (
          <p className="sh-scp-empty">No price data for {stockCode}.</p>
        )}
      </div>
      {captionLines.length > 0 && (
        <ul className="sh-sc-legend">
          {captionLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const NO_POINTS: readonly never[] = [];
