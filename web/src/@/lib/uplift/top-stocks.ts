import { decimate } from "~/@/components/charts/decimate";
import { toHomeRow, toHomeStock, type HomeStock, type RawSeries } from "./home-shorts";

/** One row of the ranking at `/top`: the home page's stock, its trend and its range. */
export interface TopStock extends HomeStock {
  /** The period's short interest in order, thinned to what a row can draw. */
  trend: number[];
  /** The period's high less its low, in percentage points. */
  range: number;
}

const TREND_POINTS = 30;

export function toTopStock(raw: RawSeries, rank: number, industry?: string): TopStock {
  const row = toHomeRow(raw, rank, industry);
  const { values } = row.series;
  return {
    ...toHomeStock(row),
    trend:
      values.length <= TREND_POINTS
        ? values
        : // Two short of the cap: the high and the low may be added.
          decimate(
            values.map((v, t) => ({ t, v })),
            TREND_POINTS - 2,
            { keepExtrema: true },
          ).points.map(({ v }) => v),
    range: Math.round((row.high - row.low) * 100) / 100,
  };
}

export const TOP_VIEWS = [
  { value: "rank", label: "Most shorted" },
  { value: "rose", label: "Biggest rises" },
  { value: "fell", label: "Biggest falls" },
  { value: "range", label: "Widest range" },
] as const;
export type TopView = (typeof TOP_VIEWS)[number]["value"];

/** The stocks of a view, in its order. A stock with no comparable change neither rose nor fell. */
export function inView(stocks: readonly TopStock[], view: TopView): TopStock[] {
  if (view === "rank") return [...stocks];
  if (view === "range") return [...stocks].sort((a, b) => b.range - a.range);
  const sign = view === "rose" ? 1 : -1;
  return stocks
    .filter(({ change }) => change !== null && Math.sign(change) === sign)
    .sort((a, b) => sign * (b.change! - a.change!));
}

export interface TopIndustry {
  name: string;
  /** Most shorted first. */
  stocks: HomeStock[];
  average: number;
}

/** The ranked stocks by the ASX's own industry, the one with the most stocks first. */
export function byIndustry(stocks: readonly HomeStock[]): TopIndustry[] {
  const groups = new Map<string, HomeStock[]>();
  for (const stock of stocks) {
    const name = stock.industry ?? "Not classified";
    groups.set(name, [...(groups.get(name) ?? []), stock]);
  }
  return [...groups]
    .map(([name, members]) => ({
      name,
      stocks: members.sort((a, b) => b.pct - a.pct),
      average: members.reduce((sum, { pct }) => sum + pct, 0) / members.length,
    }))
    .sort((a, b) => b.stocks.length - a.stocks.length || b.average - a.average);
}

/** The current page's reading of the average: 100 is no shorts, 0 is an average of 20%. */
export function sentiment(average: number): { value: number; label: string } {
  const value = Math.max(0, Math.min(100, 100 - average * 5));
  const label =
    value < 20
      ? "Extreme fear"
      : value < 40
        ? "Fear"
        : value < 60
          ? "Neutral"
          : value < 80
            ? "Greed"
            : "Extreme greed";
  return { value: Math.round(value), label };
}
