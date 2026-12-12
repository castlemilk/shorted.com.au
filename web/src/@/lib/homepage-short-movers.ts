import {
  compareShortPositions,
  comparisonNote,
  type ComparisonReason,
} from "./stocks/short-comparison";
import { timestampToMs } from "./cache-freshness";

type Series = {
  productCode: string;
  name?: string;
  latestShortPosition: number;
  points: readonly { timestamp?: unknown; shortPosition: number; totalProductInIssue?: number }[];
};

type Stock = { code: string; name: string; percent: number };
export type HomepageShortMover = Stock & { change: number };
export type UncomparedHomepageStock = Stock & {
  reason: ComparisonReason;
};

const dateInSydney = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Australia/Sydney",
});

function tradingDate(timestamp: unknown): string | null {
  const ms = timestampToMs(timestamp);
  if (ms === null || !Number.isFinite(new Date(ms).getTime())) return null;
  const pieces = dateInSydney.formatToParts(new Date(ms));
  const part = (type: string) => pieces.find((piece) => piece.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function homepageShortMovers(series: readonly Series[] = []) {
  const comparable: HomepageShortMover[] = [];
  const uncompared: UncomparedHomepageStock[] = [];

  for (const item of series) {
    if (!item || !Number.isFinite(item.latestShortPosition) || item.latestShortPosition <= 0)
      continue;
    const code = item.productCode;
    const name = item.name && item.name.length > 0 ? item.name : code;
    const stock = { code, name, percent: item.latestShortPosition };
    const points = item.points ?? [];
    const first = points[0];
    const last = points.at(-1);
    const issued = new Set(
      points
        .map((point) => point?.totalProductInIssue)
        .filter((count) => count !== undefined && count > 0),
    );
    const result = compareShortPositions(
      code,
      {
        date: tradingDate(first?.timestamp) ?? "",
        pct: first?.shortPosition ?? NaN,
        totalProductInIssue: first?.totalProductInIssue,
      },
      {
        date: tradingDate(last?.timestamp) ?? "",
        pct: last?.shortPosition ?? NaN,
        totalProductInIssue: last?.totalProductInIssue,
      },
      issued.size > 1,
    );
    if (result.change === null) {
      // Keep the explicit transition notice. A feed outage must not generate
      // fifty "missing dates" warnings in each homepage widget.
      if (result.reason !== "missing-dates" || /^(ZIP|ZIPDC)$/i.test(code)) {
        uncompared.push({ ...stock, reason: result.reason });
      }
    } else {
      comparable.push({ ...stock, change: result.change });
    }
  }
  return { comparable, uncompared };
}

export function weeklyComparisonNote(stock: UncomparedHomepageStock): string {
  return comparisonNote(stock.reason, "Weekly");
}
