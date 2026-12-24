import {
  EMPTY_FILTERS,
  formatCompact,
  formatMarketCap,
  type FilterState,
} from "~/app/screener/screener-filters";

/** The screener's ranges: what each is called, its unit, and how far its slider goes. */
export interface RangeSpec {
  key: RangeKey;
  label: string;
  /** Ends of the slider and its step, in the unit shown. The boxes take any number. */
  slider: readonly [min: number, max: number, step: number];
  unit?: string;
  prefix?: string;
  /** How many of the filter's own units one shown unit is: a market value is typed in millions. */
  scale?: number;
}

export type RangeKey =
  | "shortPct"
  | "daysToCover"
  | "shortPctChange"
  | "priceChange1m"
  | "marketCap"
  | "peRatio"
  | "dividendYield"
  | "netDirectorBuy"
  | "avgSentiment";

export const MAIN_RANGES: readonly RangeSpec[] = [
  { key: "shortPct", label: "Short interest", slider: [0, 25, 0.5], unit: "%" },
  { key: "daysToCover", label: "Days to cover", slider: [0, 40, 0.5] },
  { key: "shortPctChange", label: "Short change, 4 weeks", slider: [-5, 5, 0.1], unit: "pp" },
  { key: "priceChange1m", label: "Price change, 1 month", slider: [-50, 50, 1], unit: "%" },
  { key: "marketCap", label: "Market value", slider: [0, 20_000, 100], unit: "M", prefix: "$", scale: 1e6 },
];
export const MORE_RANGES: readonly RangeSpec[] = [
  { key: "peRatio", label: "P/E ratio", slider: [0, 60, 1] },
  { key: "dividendYield", label: "Dividend yield", slider: [0, 15, 0.5], unit: "%" },
  { key: "netDirectorBuy", label: "Net director buying", slider: [-1000, 5000, 50], unit: "K", prefix: "$", scale: 1e3 },
  { key: "avgSentiment", label: "News sentiment, −1 to 1", slider: [-1, 1, 0.1] },
];

const minus = (text: string) => text.replace("-", "−");
const money = (value: number, format: (value: number) => string) =>
  `${value < 0 ? "−" : ""}$${format(Math.abs(value))}`;

const CHIPS: Record<RangeKey, [label: string, text: (value: number) => string]> = {
  shortPct: ["Short interest", (value) => `${value}%`],
  daysToCover: ["Days to cover", (value) => String(value)],
  shortPctChange: ["Short change", (value) => `${value} pp`],
  priceChange1m: ["Price change", (value) => `${value}%`],
  marketCap: ["Market value", (value) => money(value, formatMarketCap)],
  peRatio: ["P/E", (value) => String(value)],
  dividendYield: ["Dividend yield", (value) => `${value}%`],
  netDirectorBuy: ["Director buying", (value) => money(value, formatCompact)],
  avgSentiment: ["News sentiment", (value) => String(value)],
};
const RANGE_KEYS = Object.keys(CHIPS) as RangeKey[];

export interface ActiveFilter {
  key: keyof FilterState;
  label: string;
  value: string;
}

/** The filters that are on, one for each end of a range, so that each can be taken off alone. */
export function activeFilters(filters: FilterState): ActiveFilter[] {
  const on: ActiveFilter[] = [];
  for (const key of RANGE_KEYS) {
    const [label, text] = CHIPS[key];
    const low = filters[`${key}Min`];
    const high = filters[`${key}Max`];
    if (low !== undefined) on.push({ key: `${key}Min`, label, value: `above ${minus(text(low))}` });
    if (high !== undefined) on.push({ key: `${key}Max`, label, value: `below ${minus(text(high))}` });
  }
  const { industries } = filters;
  if (industries.length > 0) {
    on.push({
      key: "industries",
      label: "Industry",
      value: industries.length > 2 ? `${industries.length} chosen` : industries.join(", "),
    });
  }
  if (filters.hasDirectorBuys) on.push({ key: "hasDirectorBuys", label: "Directors", value: "bought recently" });
  return on;
}

/** The filters with one taken off. */
export function withoutFilter(filters: FilterState, key: keyof FilterState): FilterState {
  return { ...filters, [key]: key in EMPTY_FILTERS ? EMPTY_FILTERS[key] : undefined };
}

/** Whether two sets of filters ask for the same stocks. */
export function sameFilters(a: FilterState, b: FilterState): boolean {
  return (
    a.hasDirectorBuys === b.hasDirectorBuys &&
    [...a.industries].sort().join("|") === [...b.industries].sort().join("|") &&
    RANGE_KEYS.every((key) => a[`${key}Min`] === b[`${key}Min`] && a[`${key}Max`] === b[`${key}Max`])
  );
}
