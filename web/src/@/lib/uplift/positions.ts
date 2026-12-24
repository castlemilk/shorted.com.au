import { HOME_PERIODS, type HomePeriod, type RawSeries } from "./home-shorts";
import { inView, toTopStock, type TopStock } from "./top-stocks";

/** `/shorts`: every reported position, a page at a time, and the movers among those shown. */
export const POSITION_PERIODS = HOME_PERIODS.filter(({ value }) =>
  (["1m", "3m", "6m", "1y"] as HomePeriod[]).includes(value),
);

/** The first page, which is in the HTML, and each one after it. */
export const FIRST_POSITIONS = 20;
export const MORE_POSITIONS = 50;
/** The most a new period loads at once; the rest are a press away again. */
const MOST_AT_ONCE = 120;
const MOVERS = 10;

export const POSITION_VIEWS = [
  { value: "all", label: "Current positions" },
  { value: "moves", label: "Biggest movers" },
  { value: "range", label: "Most volatile" },
] as const;
export type PositionView = (typeof POSITION_VIEWS)[number]["value"];

export interface Positions {
  stocks: TopStock[];
  /** Where the next page starts. Past `stocks.length`: a stock with one report is left out. */
  next: number;
  ended: boolean;
}

/** One answer from the API, added to the pages before it. */
export function addPositions(
  before: readonly TopStock[],
  answer: { timeSeries?: readonly RawSeries[] | null; offset?: number },
  asked: { offset: number; limit: number },
): Positions {
  const seen = new Set(before.map(({ code }) => code));
  const fresh = (answer.timeSeries ?? []).filter(({ productCode }) => !seen.has(productCode));
  const rows = answer.timeSeries?.length ?? 0;
  const to = answer.offset ?? 0;
  // An answer with rows and no offset does not say how far it read: take it as a full page.
  const read = to > asked.offset || rows === 0 ? to - asked.offset : asked.limit;
  return {
    stocks: [...before, ...fresh.map((raw, index) => toTopStock(raw, before.length + index + 1))],
    next: asked.offset + (read > 0 ? read : asked.limit),
    ended: read < asked.limit,
  };
}

/** What to ask for when the period changes: the rows on screen again, up to a limit. */
export const samePositions = (next: number) => ({
  offset: 0,
  limit: Math.max(FIRST_POSITIONS, Math.min(next, MOST_AT_ONCE)),
});

/** The ten largest rises, falls and ranges among the stocks shown. */
export const movers = (stocks: readonly TopStock[]) => ({
  rose: inView(stocks, "rose").slice(0, MOVERS),
  fell: inView(stocks, "fell").slice(0, MOVERS),
  widest: inView(stocks, "range").slice(0, MOVERS),
});

/** The period's low and high. The trend keeps both when it is thinned. */
export function lowAndHigh({ trend, pct }: TopStock): [low: number, high: number] {
  return trend.length > 0 ? [Math.min(...trend), Math.max(...trend)] : [pct, pct];
}
