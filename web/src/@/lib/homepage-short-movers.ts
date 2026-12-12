import {
  type ComparisonExclusionReason,
  corporateActionComparisonNote,
  evaluateShortComparisonWindow,
} from "./shorts/corporate-actions";

type Series = {
  productCode: string;
  name?: string;
  latestShortPosition: number;
  points: readonly { timestamp?: unknown; shortPosition: number }[];
};

type Stock = { code: string; name: string; percent: number };
export type HomepageShortMover = Stock & { change: number };
export type UncomparedHomepageStock = Stock & {
  reason: ComparisonExclusionReason;
};

export function homepageShortMovers(series: readonly Series[] = []) {
  const comparable: HomepageShortMover[] = [];
  const uncompared: UncomparedHomepageStock[] = [];

  for (const item of series) {
    if (!Number.isFinite(item.latestShortPosition) || item.latestShortPosition <= 0) continue;
    const code = item.productCode;
    const name = item.name && item.name.length > 0 ? item.name : code;
    const stock = { code, name, percent: item.latestShortPosition };
    const first = item.points[0];
    const last = item.points.at(-1);
    const verdict = evaluateShortComparisonWindow({
      code,
      firstTimestamp: first?.timestamp,
      lastTimestamp: last?.timestamp,
    });
    if (!verdict.comparable && verdict.reason) {
      uncompared.push({ ...stock, reason: verdict.reason });
      continue;
    }
    if (item.points.length < 2 || !first || !last) continue;
    const change = last.shortPosition - first.shortPosition;
    if (Number.isFinite(change)) comparable.push({ ...stock, change });
  }

  return { comparable, uncompared };
}

export function weeklyComparisonNote(stock: UncomparedHomepageStock): string {
  return corporateActionComparisonNote(stock.reason);
}
