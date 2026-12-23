import { readUiVariant } from "@/lib/ui-variant";

/**
 * Single source of truth for chart colors. Structural colors use CSS variables
 * so dark/light parity is automatic; semantic series roles keep the established
 * short=rust / price=blue identity, centralized here. Short interest is the
 * chart rust (DESIGN.md §2), not a red: true red and green are quarantined for
 * the direction of a number, and a falling price is drawn in that red.
 *
 * The UI uplift (`<html data-ui="uplift">`) draws every chart from the chart
 * tokens instead: short interest coral (`--chart-1`), price cyan (`--chart-2`),
 * volume the muted series (`--chart-8`), and gain and loss never as a series.
 * Each value below is read when a chart draws, so the classic site keeps the
 * values it always had (and the server, which cannot know the look, always
 * reads those). Only charts that render in the browser read the uplift's.
 */
const CLASSIC_THEME = {
  axis: "hsl(var(--muted-foreground))",
  axisLabel: "hsl(var(--muted-foreground))",
  grid: "hsl(var(--border))",
  crosshair: "hsl(var(--foreground))",
  tooltipBg: "hsl(var(--popover))",
  tooltipFg: "hsl(var(--popover-foreground))",
  volume: "hsl(var(--muted-foreground))",
  // Volume is a bar per session, thinner than the area it replaced, so a touch
  // stronger to read as much; the bar under a reading stronger again.
  volumeOpacity: 0.26,
  volumeActiveOpacity: 0.6,
} as const;

type Widen<T> = { readonly [K in keyof T]: T[K] extends number ? number : string };
export type ChartTheme = Widen<typeof CLASSIC_THEME>;

const UPLIFT_THEME: ChartTheme = {
  axis: "hsl(var(--chart-axis))",
  axisLabel: "hsl(var(--chart-axis))",
  grid: "hsl(var(--chart-grid))",
  crosshair: "hsl(var(--chart-cursor))",
  tooltipBg: "hsl(var(--popover))",
  tooltipFg: "hsl(var(--popover-foreground))",
  volume: "hsl(var(--chart-8))",
  volumeOpacity: 0.26,
  volumeActiveOpacity: 0.6,
};

const isUplift = () => readUiVariant() === "uplift";

/** An object whose every key reads the classic or the uplift value, per page. */
function byLook<T extends object>(classic: T, uplift: T): T {
  const out = {} as T;
  for (const key of Object.keys(classic) as (keyof T)[]) {
    Object.defineProperty(out, key, {
      enumerable: true,
      get: () => (isUplift() ? uplift : classic)[key],
    });
  }
  return Object.freeze(out);
}

export const chartTheme: ChartTheme = byLook<ChartTheme>(CLASSIC_THEME, UPLIFT_THEME);

const SERIES_PALETTE = [
  "#3b82f6",
  "#ef4444",
  "#22c55e",
  "#a855f7",
  "#f59e0b",
  "#06b6d4",
  "#ec4899",
  "#84cc16",
  "#6366f1",
  "#f97316",
] as const;

export type SeriesRole = "short" | "price" | "volume" | "series";

/** How many series colours the uplift's theme defines (`--chart-1` to `--chart-8`). */
const UPLIFT_SERIES_COUNT = 8;

/** The uplift's chart token for a role; for "series" the index picks one and wraps. */
function upliftSeriesToken(role: SeriesRole, index: number): number {
  if (role === "short") return 1;
  if (role === "price") return 2;
  if (role === "volume") return 8;
  return (((index % UPLIFT_SERIES_COUNT) + UPLIFT_SERIES_COUNT) % UPLIFT_SERIES_COUNT) + 1;
}

/** Stable color for a semantic role; for "series" use the palette index (wraps). */
export function seriesColor(role: SeriesRole, index = 0): string {
  if (isUplift()) return `hsl(var(--chart-${upliftSeriesToken(role, index)}))`;
  if (role === "short") return "#D16A47";
  if (role === "price") return "#3b82f6";
  if (role === "volume") return "#94a3b8";
  return SERIES_PALETTE[index % SERIES_PALETTE.length]!;
}

/**
 * The uplift's dark-theme series colours as literals, in token order. For a
 * surface with no stylesheet (satori resolves no custom property).
 * `design-tokens.test.ts` holds these to globals.css.
 */
export const SERIES_HEX_DARK = [
  "#FF4D2E",
  "#5CC8E0",
  "#B79CFF",
  "#9BD35A",
  "#F27BB8",
  "#D8B47A",
  "#6F9BFF",
  "#A3A09A",
] as const;

/** The uplift's `seriesColor` as a literal, for a dark surface with no stylesheet. */
export function seriesHex(role: SeriesRole, index = 0): string {
  return SERIES_HEX_DARK[upliftSeriesToken(role, index) - 1]!;
}

/**
 * Indicator lines, drawn from the theme's own tokens (DESIGN.md's "Two Rooms
 * Rule"). `--primary` is burnt amber ink on warm paper and phosphor amber on CRT
 * black, so the amber lines read on both (a fixed #FFA94D measures 1.5:1 on
 * paper). `--secondary` is avocado on paper and sage on CRT. Where a hue repeats,
 * the dash tells the lines apart. Never the signal red or green (they mean the
 * direction of a number), never the price blue, and never the clay rust
 * (`--accent`, the short series' colour on the light theme) on the price axis.
 * Short interest's averages are the series' own rust, dashed (30 days) or dotted
 * (90).
 *
 * In the uplift a line on the price axis never takes the short series' coral,
 * and no line takes gain green or loss red; short interest's averages are the
 * series' coral.
 */
const CLASSIC_INDICATORS = {
  sma20: "hsl(var(--primary))",
  sma50: "hsl(var(--secondary))",
  ema20: "hsl(var(--secondary))",
  wma20: "hsl(var(--muted-foreground))",
  sma200: "hsl(var(--foreground) / 0.7)",
  bollinger: "hsl(var(--muted-foreground))",
  shortAverage: "#D16A47",
  shortBollinger: "#D16A47",
  shortZScore: "#D16A47",
  shortVelocity: "hsl(var(--primary))",
  priceDrawdown: "hsl(var(--muted-foreground))",
  rsi: "hsl(var(--primary))",
  macd: "hsl(var(--primary))",
  macdSignal: "hsl(var(--muted-foreground))",
} as const;

export type IndicatorColors = Widen<typeof CLASSIC_INDICATORS>;

const UPLIFT_INDICATORS: IndicatorColors = {
  sma20: "hsl(var(--chart-6))",
  sma50: "hsl(var(--chart-3))",
  ema20: "hsl(var(--chart-7))",
  wma20: "hsl(var(--chart-8))",
  sma200: "hsl(var(--foreground) / 0.7)",
  bollinger: "hsl(var(--chart-8))",
  shortAverage: "hsl(var(--chart-1))",
  shortBollinger: "hsl(var(--chart-1))",
  shortZScore: "hsl(var(--chart-1))",
  shortVelocity: "hsl(var(--chart-6))",
  priceDrawdown: "hsl(var(--chart-8))",
  rsi: "hsl(var(--chart-7))",
  macd: "hsl(var(--chart-2))",
  macdSignal: "hsl(var(--chart-8))",
};

export const INDICATOR_COLORS: IndicatorColors = byLook<IndicatorColors>(
  CLASSIC_INDICATORS,
  UPLIFT_INDICATORS,
);
