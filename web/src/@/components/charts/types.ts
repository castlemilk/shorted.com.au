/** A single chart datum: epoch milliseconds + value (+ optional OHLC for price tooltips). */
export type ChartPoint = {
  t: number;
  v: number;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
};

/**
 * One renderable series. `points` are raw (pre-decimation), ascending by `t`.
 * The core decimates them and subsamples any aligned indicator arrays by the
 * same kept indices.
 */
export interface ChartSeriesSpec {
  id: string; // e.g. "PLS:short" / "PLS:price"
  label: string; // tooltip/legend label
  color: string; // resolved hex/hsl (from chart-theme)
  axis: "left" | "right"; // dual-axis assignment
  kind: "line" | "area";
  points: ChartPoint[];
  /** Optional per-point overlay values, length === points.length (subsampled with the series). */
  indicatorValues?: (number | null)[];
  /**
   * How a change between two points on this series is reported, by the
   * drag-to-measure tool and by the readout strip's latest reading (both go
   * through `seriesDelta` in chart-readout.ts).
   * "relative" (default): percentage change (vB−vA)/vA, one decimal, e.g. "+4.2%".
   * "absolute": raw delta vB−vA to two decimals, then `measureUnit`, e.g. "−1.10 pp".
   * A fall is signed with a true minus (U+2212), as here, never an ASCII hyphen.
   * Use it for a series already expressed in percent (short interest). Only a
   * relative change is market direction, so only it is coloured red or green.
   */
  measureMode?: "relative" | "absolute";
  /** Suffix for the change in "absolute" mode (e.g. "pp"), after a space. Default "". */
  measureUnit?: string;
  /** The stroke's dash pattern (stroke-dasharray), e.g. "4,3". Solid when absent. */
  dash?: string;
  /** Label the series' final value at its right end, above the line. Off when absent. */
  endLabel?: boolean;
}

/**
 * A shaded time-span drawn UNDER the series (full plot height). Generic on
 * purpose — the caller decides what a region means (e.g. short-vs-price
 * divergence) and the core just paints it by `tone`.
 *
 * "bearish" and "bullish" are the divergence pair and keep their fixed fills.
 * "live" is a neutral token tint for a span that is not a market direction
 * (the recorded track after a strategy's rules were frozen).
 */
export interface ChartRegion {
  start: number; // epoch ms (inclusive)
  end: number; // epoch ms (inclusive)
  tone: "bearish" | "bullish" | "live";
  label?: string;
}

export interface AxisSpec {
  side: "left" | "right";
  label?: string;
  format?: (v: number) => string; // tick + tooltip formatter
  domain?: [number, number]; // optional hard domain
}

/**
 * An overlay indicator drawn on a target series' axis. All value arrays are
 * aligned 1:1 to that series' RAW points; the core subsamples them by the same
 * LTTB indices it uses for the series.
 */
export interface SeriesIndicator {
  id: string;
  seriesId: string; // which series it overlays (axis + decimation alignment)
  label: string;
  color: string;
  values: (number | null)[];
  dash?: string;
  upper?: (number | null)[]; // optional band (e.g. Bollinger)
  middle?: (number | null)[];
  lower?: (number | null)[];
}

/** An oscillator drawn in its own sub-panel; values aligned to `seriesId` (or the first series). */
export interface OscillatorSpec {
  id: string;
  /** Optional target series id whose raw points/decimation indices align with `values`. Defaults to series[0]. */
  seriesId?: string;
  label: string;
  color: string;
  values: (number | null)[];
  dash?: string;
  reference?: number[]; // horizontal guide levels (e.g. [30, 50, 70])
  domain?: [number, number]; // default [0, 100]
  /** The panel's name, drawn at its top left (e.g. "RSI 14"). Not drawn when absent. */
  caption?: string;
  /** Additional lines on the same panel (e.g. STOCH %D, ADX +DI/-DI). */
  extraLines?: { values: (number | null)[]; color: string; dash?: string }[];
  /**
   * "area" fills the line down to the panel's zero (or its floor when zero is
   * off the domain), draws the chart's regions in the panel, and labels its
   * ticks: a drawdown. Default "line".
   */
  kind?: "line" | "area";
  /** Suffix for the tick labels, e.g. "%". Default none. */
  unit?: string;
  /**
   * Value callouts on the panel, read against its own domain: a drawdown's
   * trough ("−18.6%" at −18.6). Drawn in the panel with its scale, not on the
   * plot's. Off when absent.
   */
  annotations?: readonly OscillatorAnnotation[];
}

/** A dot and callout on an oscillator panel at a session, read on the panel's domain. */
export interface OscillatorAnnotation {
  t: number; // epoch ms
  v: number;
  label: string;
}

export interface StockChartProps {
  series: ChartSeriesSpec[]; // 1..N
  volume?: ChartPoint[]; // single-path; hidden in compact / on mobile
  indicators?: SeriesIndicator[];
  oscillators?: OscillatorSpec[];
  /** Shaded time-spans drawn under the series (e.g. short-vs-price divergence). */
  regions?: ChartRegion[];
  /** Reference levels drawn over the series (the strategy's pivot, averages, 52-week range). */
  levels?: readonly ChartLevel[];
  /** Shaded value bands drawn under the series (a base). */
  bands?: readonly ChartBand[];
  /** Vertical session markers (a breakout). */
  markers?: readonly ChartMarker[];
  /** Dots on a series at a session (an entry, an exit). Off when absent. */
  events?: readonly ChartEvent[];
  /** Value callouts beside a point (a trough). Off when absent. */
  annotations?: readonly ChartAnnotation[];
  leftAxis?: AxisSpec;
  rightAxis?: AxisSpec;
  viewMode?: "absolute" | "normalized"; // default "absolute"
  showBrush?: boolean; // default true in "full"
  /**
   * The chart's total height in px, readout strip included. Omitted, the chart
   * fills its parent instead: it takes the height ParentSize measures there and
   * draws nothing while that is under 10px. The parent needs a definite height
   * (a box sized by CSS, say); an auto-height one measures as nothing.
   */
  height?: number;
  variant?: "full" | "compact"; // compact: no axis labels, no volume, no brush
  decimationTargetPerPx?: number; // default 2
  /**
   * Where the reading goes. "strip" (default): a strip above the plot that shows
   * the latest values, then the hovered, pinned or measured ones, so nothing ever
   * covers the plot. Its height depends only on the chart's width and how many
   * series it shows: one 28px row from 640px wide, and below that a headline row
   * and a row for each series. "tooltip": the floating card that follows the
   * cursor (dashboard widgets, small embeds). A strip that would leave the plot
   * under READOUT_MIN_PLOT px falls back to the tooltip.
   */
  readout?: "strip" | "tooltip";
  /**
   * Series the strip holds a row for that have not arrived. A phone strip has a
   * row for each series, so one that lands after the first (the Combined view
   * loads its price and its short interest separately) would grow the strip by
   * 18px and move the plot under it. The strip is sized for the greater of this
   * and the number of series, and the rows of the series still to come are
   * empty. It changes nothing from 640px wide, where the strip is one row
   * whatever it shows, and nothing in the tooltip mode.
   */
  readoutReserveSeries?: number;
  /**
   * Draw the volume bars at a phone width too (at or under 500px the chart
   * otherwise drops them). For a panel that is narrow by design, where the
   * volume is the only context the price line has. Nothing changes on a compact
   * chart, which never draws volume.
   */
  keepVolumeOnNarrow?: boolean;
  /**
   * Draw the indicators' names as a legend inside the plot, at its top left. Not
   * drawn on a compact chart.
   */
  indicatorLegend?: boolean;
  /**
   * Fit the value axes to the indicator lines and bands as well as the series, so
   * an average above the last close is on screen. Absolute view only.
   */
  indicatorsInDomain?: boolean;
  /**
   * Optional synchronized timestamp (epoch ms) driven by a sibling chart in the
   * same dashboard (Paprika-style cross-widget cursor sync). Ignored while this
   * chart has its own active hover or pin.
   */
  syncedTime?: number | null;
  /**
   * Called when this chart's active hover/pin timestamp changes, so a parent
   * dashboard cursor store can synchronize sibling charts.
   */
  onHoverTimeChange?: (t: number | null) => void;
}

/** A horizontal reference line on one axis, optionally bounded to a time span. */
export interface ChartLevel {
  axis: "left" | "right";
  value: number;
  label: string;
  color: string;
  dash?: string;
  from?: number; // epoch ms
  to?: number; // epoch ms
  /** Box the label on a card-coloured tag, so a level reads as a price (a pivot, a last close). */
  tag?: boolean;
}

/**
 * A dot on a series at a point in time: a session the reader should see, such as
 * an entry (amber) or an exit (clay rust). `neutral` is the foreground.
 */
export interface ChartEvent {
  t: number; // epoch ms
  v: number;
  tone: "entry" | "exit" | "neutral";
  label?: string;
  /** Which axis `v` is read against. Default "left". */
  axis?: "left" | "right";
}

/** A value callout beside a point, such as a drawdown's trough. */
export interface ChartAnnotation {
  t: number; // epoch ms
  v: number;
  label: string;
  /** Which axis `v` is read against. Default "left". */
  axis?: "left" | "right";
}

/** A shaded value band between `low` and `high` over a time span. */
export interface ChartBand {
  axis: "left" | "right";
  low: number;
  high: number;
  from: number;
  to: number;
  color: string;
  label?: string;
}

/** A vertical session marker. */
export interface ChartMarker {
  t: number;
  label: string;
  color: string;
}
