/**
 * How each indicator is drawn in the uplift: a palette colour, and a dash where two share one.
 * Keyed by the registry's ids (`@/components/charts/chart-indicators.ts`). An id that is not
 * here keeps the colour the registry gave it.
 */
export const INDICATOR_LOOK: Readonly<Partial<Record<string, { colour: string; dash?: string }>>> = {
  sma20: { colour: "var(--chart-6)" },
  sma50: { colour: "var(--chart-3)" },
  ema20: { colour: "var(--chart-3)", dash: "6 3" },
  wma20: { colour: "var(--chart-8)", dash: "2 3" },
  "short-avg-30d": { colour: "var(--chart-6)", dash: "5 3" },
  sma200: { colour: "var(--chart-7)" },
  bb20: { colour: "var(--chart-8)", dash: "4 3" },
  rsi14: { colour: "var(--chart-7)" },
  macd: { colour: "var(--chart-7)" },
  "price-drawdown": { colour: "var(--chart-8)" },
  "short-avg-90d": { colour: "var(--chart-5)", dash: "2 3" },
  "short-bb20": { colour: "var(--chart-1)", dash: "4 3" },
  "short-zscore": { colour: "var(--chart-1)" },
  "short-velocity": { colour: "var(--chart-5)" },
  sma150: { colour: "var(--chart-5)" },
};
