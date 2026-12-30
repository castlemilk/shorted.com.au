"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  NO_INDICATORS,
  drawnIndicatorIds,
  indicatorsWithoutValues,
  menuIndicators,
  readyIndicators,
  toggleIndicator,
  visibleIndicators,
  type ChartIndicatorId,
} from "~/@/components/charts/chart-indicators";
import { useChartPrefs } from "~/@/components/charts/chart-prefs";
import {
  CHART_PERIODS,
  CHART_PERIOD_PHRASE,
  CHART_VIEWS,
  buildChartView,
  resolveChartView,
  type ChartPeriod,
} from "~/@/components/charts/chart-views";
import { computeDivergenceRegions } from "~/@/components/charts/divergence";
import {
  IndicatorMenuPanel,
  useIndicatorAccess,
  useIndicatorMenu,
} from "~/@/components/charts/indicator-menu";
import type { StockChartPanelProps } from "~/@/components/charts/StockChartPanel";
import type { ChartPoint } from "~/@/components/charts/types";
import { useIndicatorHistory } from "~/@/components/charts/use-indicator-history";
import { useStockChartData } from "~/@/components/charts/use-stock-chart-data";
import { EmbedDialog } from "~/@/components/ui/embed-dialog";
import { cx, signed } from "../format";
import { Icon } from "../primitives";
import { RangePicker } from "../range-picker";
import type { DrawTool, Drawing } from "./drawings";
import { INDICATOR_LOOK } from "./indicator-look";
import { StackedChart } from "./stacked-chart";

const PERIODS = CHART_PERIODS.map((value) => ({
  value,
  label: value === "max" ? "Max" : value.toUpperCase(),
}));
const NO_POINTS: readonly ChartPoint[] = [];

const TOOLS: readonly { id: DrawTool; label: string; hint?: string; art: ReactNode }[] = [
  { id: "cursor", label: "Crosshair", art: <path d="M12 3v18M3 12h18" /> },
  {
    id: "measure",
    label: "Measure",
    hint: "Drag across the chart to measure a span.",
    art: <path d="M4 7v10M20 7v10M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3" />,
  },
  {
    id: "level",
    label: "Level line",
    hint: "Click the price or the short interest to draw a level.",
    art: <path d="M3 12h18M7 9v6M17 9v6" />,
  },
  {
    id: "trend",
    label: "Trend line",
    hint: "Click where the line starts, then where it ends.",
    art: (
      <>
        <path d="M6 17L18 7" />
        <circle cx="5" cy="18" r="1.6" />
        <circle cx="19" cy="6" r="1.6" />
      </>
    ),
  },
];

const STYLES = [
  { id: "line", label: "Line", art: <path d="M3 16l5-6 4 4 8-9" /> },
  {
    id: "candles",
    label: "Candles",
    art: <path d="M8 4v3M8 15v4M6 7h4v8H6zM16 3v4M16 13v5M14 7h4v6h-4z" />,
  },
] as const;

/** A row of icon choices. A radio group in meaning, one tab stop each so none is hidden. */
function IconChoice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string; art: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="sh-tgroup" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          aria-label={option.label}
          title={option.label}
          className={cx("sh-tbtn", option.id === value && "is-active")}
          onClick={() => onChange(option.id)}
        >
          <svg
            className="sh-icon"
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            {option.art}
          </svg>
        </button>
      ))}
    </div>
  );
}

/**
 * The stock page's chart in the uplift: the same data, periods, views, indicators, sign-in
 * lock, divergence, correlation and embed as `StockChartPanel`, on the stacked panes. It adds
 * candles and drawing tools. What the reader draws lasts while the page is open, and stays
 * with its stock.
 */
export function UpliftStockChartPanel({
  stockCode,
  defaultPeriod = "1y",
  defaultView = "combined",
  prefsKey,
}: StockChartPanelProps) {
  const [{ period, view, indicators: chosen, showDivergence }, setPrefs] = useChartPrefs({
    stockCode,
    prefsKey,
    defaults: {
      period: defaultPeriod,
      view: defaultView,
      indicators: NO_INDICATORS,
      showDivergence: false,
    },
  });
  const [candles, setCandles] = useState(false);
  const [tool, setTool] = useState<DrawTool>("cursor");
  const [drawings, setDrawings] = useState<readonly Drawing[]>([]);

  const { short, price, volume, correlation, anyLoading, isError, failed } =
    useStockChartData(stockCode, period);
  const shown = resolveChartView(view, { price, short });
  const access = useIndicatorAccess("session");
  // Only for the way back after signing in, which is read in the browser.
  const pathname = usePathname();
  const visible = useMemo(
    () => visibleIndicators(chosen, { view: shown, access }),
    [chosen, shown, access],
  );
  const history = useIndicatorHistory(stockCode, period, visible);
  const drawn = useMemo(
    () =>
      readyIndicators(
        visible,
        { price: history.pricePending, short: history.shortPending },
        history.waiting,
      ),
    [visible, history.pricePending, history.shortPending, history.waiting],
  );
  const menu = useIndicatorMenu();
  // The menu's colour marks are the lines' own (indicator-look.ts), not the registry's.
  const menuItems = useMemo(
    () =>
      menuIndicators(shown).map((item) => {
        const look = INDICATOR_LOOK[item.id];
        return look ? { ...item, color: look.colour, dash: look.dash } : item;
      }),
    [shown],
  );

  const regions = useMemo(
    () =>
      showDivergence && shown === "combined" ? computeDivergenceRegions(price, short) : [],
    [showDivergence, shown, price, short],
  );
  const { indicators, oscillators, volume: bars } = useMemo(
    () =>
      buildChartView(view, {
        stockCode,
        short,
        price,
        volume,
        indicators: drawn,
        pending: history.waiting,
        history: { price: history.price, short: history.short },
      }),
    [view, stockCode, short, price, volume, drawn, history.waiting, history.price, history.short],
  );
  const noHistory = useMemo(
    () =>
      indicatorsWithoutValues(visible, {
        drawn: drawnIndicatorIds({ indicators, oscillators }),
        waiting: history.waiting,
        hasData: { price: price.length > 0, short: short.length > 0 },
      }),
    [visible, indicators, oscillators, history.waiting, price.length, short.length],
  );

  const next = {
    period,
    view,
    shown,
    correlation,
    price: shown === "short" ? NO_POINTS : price,
    short: shown === "price" ? NO_POINTS : short,
    volume: bars ?? NO_POINTS,
    indicators,
    oscillators,
    regions,
  };
  // The chart of the period before stays until the next one is whole. An empty box in its place
  // is not its height, and the page under it would jump twice.
  const settled = !anyLoading && history.waiting.length === 0;
  const last = useRef<typeof next | null>(null);
  useEffect(() => {
    if (settled) last.current = next;
  });
  const before = last.current;
  const stale = !settled && !isError && before?.view === view && before.period !== period;
  const plotted = stale ? before : next;
  // The tools stay where they are too: while the first figures load, those of the view asked for.
  const toolsFor = settled || isError ? shown : stale ? before.shown : view;
  const hasData = plotted.price.length > 0 || plotted.short.length > 0;
  // One of the two did not load: said, or the chart reads as if there were none of it.
  const missing =
    anyLoading || isError
      ? null
      : failed?.short && view !== "price"
        ? "Short interest"
        : failed?.price && view !== "short"
          ? "The price"
          : null;
  const count = visible.length - noHistory.length;
  const hint = TOOLS.find(({ id }) => id === tool)?.hint;
  const choosePeriod = (next: ChartPeriod) => setPrefs({ period: next });
  const name = CHART_VIEWS.find(({ id }) => id === plotted.shown)?.label ?? "Chart";

  return (
    <div className="sh-scp">
      <div className="sh-ctb">
        <div className="sh-ctb-row">
          <div className="sh-seg" role="group" aria-label="Chart view">
            {CHART_VIEWS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={view === option.id}
                className={cx("sh-seg-opt", view === option.id && "is-active")}
                onClick={() => setPrefs({ view: option.id })}
              >
                <span className="sh-wide-only">{option.label}</span>
                <span className="sh-narrow-only">{option.shortLabel}</span>
              </button>
            ))}
          </div>
          <RangePicker label="Period" options={PERIODS} value={period} onChange={choosePeriod} />
        </div>
        <div className="sh-ctb-row sh-ctb-row--tools">
          <div className="sh-ctb-tools">
            {toolsFor !== "short" && (
              <IconChoice
                label="Price style"
                options={STYLES}
                value={candles ? "candles" : "line"}
                onChange={(id) => setCandles(id === "candles")}
              />
            )}
            <button
              ref={menu.triggerRef}
              type="button"
              className={cx("sh-ctb-btn", (count > 0 || menu.open) && "is-on")}
              aria-expanded={menu.open}
              aria-controls={menu.open ? menu.id : undefined}
              onClick={menu.toggle}
            >
              <Icon name="chart" size={16} />
              Indicators
              {count > 0 && (
                <>
                  <span className="sh-ctb-count sh-num" aria-hidden>
                    {count}
                  </span>
                  <span className="sh-visually-hidden">, {count} on</span>
                </>
              )}
            </button>
            {view === "combined" && (
              <button
                type="button"
                className={cx("sh-ctb-btn", showDivergence && "is-on")}
                aria-pressed={showDivergence}
                title="Shade spans where short interest and price move the same way: shorts building into a rally, or covering into a slide"
                onClick={() => setPrefs({ showDivergence: !showDivergence })}
              >
                <span className="sh-ctb-halfdot" aria-hidden />
                Divergence
              </button>
            )}
            <IconChoice label="Drawing tools" options={TOOLS} value={tool} onChange={setTool} />
          </div>
          <div className="sh-ctb-tools">
            {plotted.shown === "combined" && plotted.correlation !== null && (
              <span
                className="sh-ctb-corr"
                title="Correlation of price and short interest over this period"
              >
                Correlation <b className="sh-num">{signed(plotted.correlation, 2)}</b>
              </span>
            )}
            <EmbedDialog
              target={{ kind: "chart", code: stockCode, view, period }}
              className="sh-ctb-btn sh-ctb-btn--ghost"
            />
          </div>
        </div>
        {(hint !== undefined || drawings.length > 0) && (
          <div className="sh-drawrow">
            {hint && <span className="sh-drawrow-hint">{hint}</span>}
            {drawings.length > 0 && (
              <button type="button" className="sh-ctb-btn" onClick={() => setDrawings([])}>
                <Icon name="close" size={14} />
                Clear {drawings.length === 1 ? "the line" : `${drawings.length} lines`}
              </button>
            )}
          </div>
        )}
      </div>

      <div className={cx("sh-scp-plot", stale && "is-stale")} aria-busy={!settled || undefined}>
        {menu.open && (
          <IndicatorMenuPanel
            id={menu.id}
            items={menuItems}
            selected={chosen}
            noHistory={noHistory}
            onToggle={(id) => setPrefs({ indicators: toggleIndicator(chosen, id) })}
            access={access}
            signIn={{ callbackUrl: pathname ?? "/" }}
            onClose={menu.close}
            triggerRef={menu.triggerRef}
            className="left-0 top-0"
          />
        )}
        {isError ? (
          <p className="sh-scp-empty">The chart did not load. Try again in a minute.</p>
        ) : hasData ? (
          <StackedChart
            code={stockCode}
            label={`${stockCode} chart, ${CHART_PERIOD_PHRASE[plotted.period]}. ${name}.`}
            price={plotted.price}
            short={plotted.short}
            volume={plotted.volume}
            indicators={plotted.indicators}
            oscillators={plotted.oscillators}
            regions={plotted.regions}
            candles={candles}
            tool={tool}
            drawings={drawings}
            onDraw={(drawing) => setDrawings((all) => [...all, drawing])}
            onRemoveIndicator={(id) =>
              setPrefs({ indicators: chosen.filter((item: ChartIndicatorId) => item !== id) })
            }
          />
        ) : anyLoading ? (
          <span className="sh-pending sh-scp-wait" role="status" aria-label="Loading chart" />
        ) : (
          <p className="sh-scp-empty">
            {missing
              ? `${missing} did not load. Try again in a minute.`
              : `No chart data for ${stockCode} in this period.`}
          </p>
        )}
      </div>
      {missing && hasData && (
        <p className="sh-sc-legend" role="status">
          {missing} did not load, so only {failed?.short ? "the price" : "short interest"} is drawn.
        </p>
      )}
      {regions.length > 0 && (
        <div className="sh-sc-legend">
          <span className="sh-chart-key">
            <i className="sh-sc-key-bear" /> Shorts building into price strength
          </span>
          <span className="sh-chart-key">
            <i className="sh-sc-key-bull" /> Shorts covering into price weakness
          </span>
        </div>
      )}
    </div>
  );
}
