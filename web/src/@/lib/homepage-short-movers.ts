import { timestampToMs } from "./cache-freshness";

type Series = {
  productCode: string;
  name?: string;
  latestShortPosition: number;
  points: readonly { timestamp?: unknown; shortPosition: number }[];
};

type Stock = { code: string; name: string; percent: number };
export type HomepageShortMover = Stock & { change: number };
export type UncomparedHomepageStock = Stock & {
  reason: "consolidation" | "missing-dates";
};

const dateInSydney = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Australia/Sydney",
});

// ASX notice 1334.26.11: consolidated shares traded as ZIPDC from
// 23 November; normal ZIP trading resumed on 2 December. ASIC reported
// both codes during the transition. Do not stitch or rescale the rows here.
// https://asxonline.com/content/asxonline/public/notices/2026/november/1334.26.11.html
const ZIP_TRANSITION_START = "2026-11-23";
const ZIP_NORMAL_TRADING_RESUMED = "2026-12-02";

function tradingDate(timestamp: unknown): string | null {
  const ms = timestampToMs(timestamp);
  if (ms === null || !Number.isFinite(new Date(ms).getTime())) return null;
  const pieces = dateInSydney.formatToParts(new Date(ms));
  const part = (type: string) => pieces.find((piece) => piece.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function zipComparisonReason(
  code: string,
  firstTimestamp: unknown,
  lastTimestamp: unknown,
): UncomparedHomepageStock["reason"] | null {
  if (code !== "ZIP" && code !== "ZIPDC") return null;
  const first = tradingDate(firstTimestamp);
  const last = tradingDate(lastTimestamp);
  if (!first || !last || first >= last) return "missing-dates";
  if (first < ZIP_NORMAL_TRADING_RESUMED && last >= ZIP_TRANSITION_START) {
    return "consolidation";
  }
  return null;
}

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
    const reason = zipComparisonReason(
      code.trim().toUpperCase(),
      first?.timestamp,
      last?.timestamp,
    );
    if (reason) {
      uncompared.push({ ...stock, reason });
      continue;
    }
    if (item.points.length < 2 || !first || !last) continue;
    const change = last.shortPosition - first.shortPosition;
    if (Number.isFinite(change)) comparable.push({ ...stock, change });
  }

  return { comparable, uncompared };
}

export function weeklyComparisonNote(stock: UncomparedHomepageStock): string {
  return stock.reason === "consolidation"
    ? "Weekly comparison unavailable across the share consolidation."
    : "Weekly comparison unavailable for these report dates.";
}
