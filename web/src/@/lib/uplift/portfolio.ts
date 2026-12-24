import type { HoldingShortExposure } from "~/app/portfolio/components/portfolio-short-brief";

export interface ExposurePart {
  code: string;
  /** Percentage points of the portfolio's weighted short interest that this stock accounts for. */
  points: number;
}

export interface ShortExposure {
  /** Largest first. They add up to the weighted short interest. */
  parts: ExposurePart[];
  /** Share of the counted value, in percent, in stocks more than 10% short. Null with none counted. */
  aboveTenPct: number | null;
}

/**
 * How each holding adds to the portfolio's short interest. A holding with no price or no
 * short reading is left out of both sides, as in `summarizePortfolioShortExposure`.
 */
export function shortExposure(holdings: readonly HoldingShortExposure[]): ShortExposure {
  const counted = holdings.flatMap(({ symbol, marketValue, shortPct }) =>
    marketValue !== null && marketValue > 0 && shortPct !== null && Number.isFinite(shortPct)
      ? [{ code: symbol, value: marketValue, shortPct }]
      : [],
  );
  const total = counted.reduce((sum, { value }) => sum + value, 0);
  if (!(total > 0)) return { parts: [], aboveTenPct: null };
  const crowded = counted.filter(({ shortPct }) => shortPct > 10);
  return {
    parts: counted
      .map(({ code, value, shortPct }) => ({ code, points: (value * shortPct) / total }))
      .sort((a, b) => b.points - a.points),
    aboveTenPct: (crowded.reduce((sum, { value }) => sum + value, 0) / total) * 100,
  };
}

const dollars = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
  maximumFractionDigits: 0,
});

/** `$12,033`. */
export const money = (value: number): string => dollars.format(value);

/** `+$6,104` or `−$745`. A change that rounds to nothing carries no sign. */
export function signedMoney(value: number): string {
  const size = dollars.format(Math.abs(value));
  if (Math.round(Math.abs(value)) === 0) return size;
  return (value > 0 ? "+" : "−") + size;
}
