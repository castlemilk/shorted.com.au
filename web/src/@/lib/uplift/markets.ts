import { formatCompanyName } from "~/@/lib/company-name";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { toHomeRow, type HomeStock } from "./home-shorts";
import { byIndustry } from "./top-stocks";

/** Rows and figures for the uplift's market, industry and compare pages. Plain functions. */

/** What a day's report says about one security. */
export interface DayStock {
  productCode: string;
  name: string;
  percentageShorted: number;
  totalProductInIssue?: number;
  industry?: string;
  securityType?: string;
}

export interface DayReport {
  /** YYYY-MM-DD. */
  date: string;
  stocks: readonly DayStock[];
}

export interface DayRow {
  rank: number;
  code: string;
  name: string;
  /** Set for anything but an ordinary share. */
  type?: string;
  industry?: string;
  pct: number;
  /** Percentage points since the report before, or null when the two cannot be compared. */
  change: number | null;
  note?: string;
}

/** How far down the report before is read, so that a stock new to the fifty still has a change. */
export const COMPARED = 100;

/** A day's list in its order, each with its change since the report before. */
export function dayRows(report: DayReport, before?: DayReport | null): DayRow[] {
  const earlier = new Map(before?.stocks.map((stock) => [stock.productCode, stock]));
  return report.stocks.map((stock, index) => {
    const code = stock.productCode;
    const previous = earlier.get(code);
    const point = (date: string, { percentageShorted, totalProductInIssue }: DayStock) => ({
      timestamp: `${date}T00:00:00Z`,
      shortPosition: percentageShorted,
      totalProductInIssue,
    });
    // The home page's rule for a like for like change, over two reports.
    const { change, note } = toHomeRow(
      {
        productCode: code,
        latestShortPosition: stock.percentageShorted,
        points: [
          ...(before && previous ? [point(before.date, previous)] : []),
          point(report.date, stock),
        ],
      },
      index + 1,
    );
    const industry = industryLabel(stock.industry);
    return {
      rank: index + 1,
      code,
      name: formatCompanyName(stock.name, code) || code,
      ...(stock.securityType && stock.securityType !== "ordinary"
        ? { type: stock.securityType === "etf" ? "ETF" : stock.securityType }
        : {}),
      ...(industry ? { industry } : {}),
      pct: stock.percentageShorted,
      change,
      ...(change === null
        ? { note: previous ? note : `Not in the first ${COMPARED} of the report before` }
        : {}),
    };
  });
}

/** The largest rises and falls of a list. A change that rounds to zero is neither. */
export function dayMoves(rows: readonly DayRow[], count = 5) {
  const by = (sign: 1 | -1) =>
    rows
      .filter(({ change }) => change !== null && Math.abs(change) >= 0.01 && Math.sign(change) === sign)
      .sort((a, b) => sign * (b.change! - a.change!))
      .slice(0, count);
  return { rose: by(1), fell: by(-1) };
}

/** Dates, newest first, under their month (YYYY-MM). */
export function byMonth(dates: readonly string[]): { month: string; dates: string[] }[] {
  const months = new Map<string, string[]>();
  for (const date of dates) {
    const month = date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), date]);
  }
  return [...months].map(([month, days]) => ({ month, dates: days }));
}

export interface IndustryTile {
  name: string;
  stocks: number;
  average: number;
  /** Average change of the stocks that have a comparable one, or null when none has. */
  change: number | null;
  tone: string;
}

/** Where the map's colour steps, in percentage points. */
export const TILE_STEPS = [0.1, 0.5, 1.5] as const;

/** The listed stocks by industry, the one with the most stocks first. */
export function industryTiles(stocks: readonly HomeStock[]): IndustryTile[] {
  return byIndustry(stocks).map((group) => {
    const changes = group.stocks.flatMap(({ change }) => (change === null ? [] : [change]));
    const change = changes.length
      ? changes.reduce((sum, value) => sum + value, 0) / changes.length
      : null;
    const size = Math.abs(change ?? 0);
    const step = TILE_STEPS.filter((edge) => size >= edge).length;
    return {
      name: group.name,
      stocks: group.stocks.length,
      average: group.average,
      change,
      tone: change === null ? "na" : step === 0 ? "flat" : `${change > 0 ? "l" : "g"}${step}`,
    };
  });
}

/** How many stocks of an industry the feed carries: its most shorted (GetIndustryTreeMap). */
export const INDUSTRY_CAP = 50;

/** What an industry's average is the average of. */
export function industryCover(name: string, stockCount: number): string {
  if (!industryLabel(name)) return "Stocks the ASX has not classified";
  if (stockCount >= INDUSTRY_CAP) return `The ${stockCount} most shorted in the industry`;
  return stockCount === 1
    ? "The one company with a reported short position"
    : "Every company with a reported short position";
}
