/**
 * The screener's filters as plain numbers, and how its figures read. Pure: no React and no
 * generated protobuf. Shared by the current screener and the uplift's.
 */

// Local filter state (using plain numbers, not proto objects)
export interface FilterState {
  shortPctMin?: number;
  shortPctMax?: number;
  shortPctChangeMin?: number;
  shortPctChangeMax?: number;
  marketCapMin?: number;
  marketCapMax?: number;
  priceChange1mMin?: number;
  priceChange1mMax?: number;
  peRatioMin?: number;
  peRatioMax?: number;
  dividendYieldMin?: number;
  dividendYieldMax?: number;
  netDirectorBuyMin?: number;
  netDirectorBuyMax?: number;
  avgSentimentMin?: number;
  avgSentimentMax?: number;
  daysToCoverMin?: number;
  daysToCoverMax?: number;
  industries: string[];
  hasDirectorBuys: boolean;
}

export const EMPTY_FILTERS: FilterState = {
  industries: [],
  hasDirectorBuys: false,
};

// Active filter descriptions for badges
export function getActiveFilterDescriptions(f: FilterState): string[] {
  const desc: string[] = [];
  if (f.shortPctMin !== undefined) desc.push(`Short > ${f.shortPctMin}%`);
  if (f.shortPctMax !== undefined) desc.push(`Short < ${f.shortPctMax}%`);
  if (f.shortPctChangeMin !== undefined)
    desc.push(`Short chg > ${f.shortPctChangeMin}pp`);
  if (f.shortPctChangeMax !== undefined)
    desc.push(`Short chg < ${f.shortPctChangeMax}pp`);
  if (f.marketCapMin !== undefined)
    desc.push(`MCap > $${formatMarketCap(f.marketCapMin)}`);
  if (f.marketCapMax !== undefined)
    desc.push(`MCap < $${formatMarketCap(f.marketCapMax)}`);
  if (f.priceChange1mMin !== undefined)
    desc.push(`Price chg > ${f.priceChange1mMin}%`);
  if (f.priceChange1mMax !== undefined)
    desc.push(`Price chg < ${f.priceChange1mMax}%`);
  if (f.peRatioMin !== undefined) desc.push(`P/E > ${f.peRatioMin}`);
  if (f.peRatioMax !== undefined) desc.push(`P/E < ${f.peRatioMax}`);
  if (f.dividendYieldMin !== undefined)
    desc.push(`Yield > ${f.dividendYieldMin}%`);
  if (f.dividendYieldMax !== undefined)
    desc.push(`Yield < ${f.dividendYieldMax}%`);
  if (f.netDirectorBuyMin !== undefined)
    desc.push(`Dir buy > $${formatCompact(f.netDirectorBuyMin)}`);
  if (f.netDirectorBuyMax !== undefined)
    desc.push(`Dir buy < $${formatCompact(f.netDirectorBuyMax)}`);
  if (f.avgSentimentMin !== undefined)
    desc.push(`Sentiment > ${f.avgSentimentMin}`);
  if (f.avgSentimentMax !== undefined)
    desc.push(`Sentiment < ${f.avgSentimentMax}`);
  if (f.daysToCoverMin !== undefined)
    desc.push(`DTC > ${f.daysToCoverMin}`);
  if (f.daysToCoverMax !== undefined)
    desc.push(`DTC < ${f.daysToCoverMax}`);
  if (f.industries.length > 0)
    desc.push(
      `Industry: ${f.industries.length > 2 ? `${f.industries.length} selected` : f.industries.join(", ")}`,
    );
  if (f.hasDirectorBuys) desc.push("Has director buys");
  return desc;
}

export function formatMarketCap(value: number): string {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(0)}M`;
  return formatCompact(value);
}

export function formatCompact(value: number): string {
  if (Math.abs(value) >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (Math.abs(value) >= 1e3) return `${(value / 1e3).toFixed(0)}K`;
  return value.toFixed(0);
}

export function formatPercent(value: number, decimals = 2): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(decimals)}%`;
}

export function formatDollars(value: number): string {
  // A few cents of net buying is no "-$0".
  if (Math.abs(value) < 0.5) return "$0";
  const prefix = value < 0 ? "-$" : "$";
  return `${prefix}${formatCompact(Math.abs(value))}`;
}
