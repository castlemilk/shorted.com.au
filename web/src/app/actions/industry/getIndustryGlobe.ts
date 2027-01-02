import { getAvailableDates, getMarketByDate } from "~/app/actions/market/getMarketByDate";
import { sharedRead } from "~/app/actions/shared-read";
import { shortsLatestCacheTags } from "~/app/actions/stockPageCache";
import { isEligibleTopShortsInstrument } from "~/@/lib/top-shorts-filter";
import { KNOWN_INCOMPLETE, movedTogether } from "~/@/lib/uplift/home-day";
import { layOutGlobe, type IndustryGlobeData, type SizedReport } from "~/@/lib/uplift/industry-globe";

/** The API's most for one call, and more than a report has held. */
const WHOLE_REPORT = 1000;
const TOP = 20;
const MONTH_DAYS = 28;
/** Enough days back to find a report from a month before. */
const DAYS_READ = 40;
const REVALIDATE_SECONDS = 21_600;

/** A whole report, funds and debt left out as the ranking leaves them out. */
async function readReport(date: string): Promise<SizedReport | null> {
  const answer = await getMarketByDate(date, WHOLE_REPORT, 0).catch(() => undefined);
  const stocks = answer?.stocks?.filter(
    (stock) => isEligibleTopShortsInstrument(stock) && !/^(etf|debt)$/i.test(stock.securityType ?? ""),
  );
  if (!stocks?.length) return null;
  return {
    date,
    stocks: stocks.map((stock) => ({
      productCode: stock.productCode,
      name: stock.name,
      percentageShorted: stock.percentageShorted,
      totalProductInIssue: Number(stock.totalProductInIssue) || undefined,
      industry: stock.industry,
      marketCap: Number(stock.marketCap) || 0,
    })),
  };
}

/** Whether nearly all of the most shorted fell at once: filings missing, not a market that moved. */
function looksIncomplete(now: SizedReport, before: SizedReport | null): boolean {
  if (!before) return false;
  const earlier = new Map(before.stocks.map(({ productCode, percentageShorted }) => [productCode, percentageShorted]));
  const top = before.stocks.slice(0, TOP).map(({ productCode }) => productCode);
  const rows = now.stocks
    .filter(({ productCode }) => top.includes(productCode))
    .map(({ productCode, percentageShorted }) => ({ code: productCode, pct: percentageShorted }));
  return movedTogether(earlier, rows)?.way === "fell";
}

async function readGlobe(): Promise<IndustryGlobeData> {
  const { dates } = await getAvailableDates(DAYS_READ);
  const good = dates.filter((date) => !(KNOWN_INCOMPLETE as readonly string[]).includes(date)).sort().reverse();
  const [latest, previous] = await Promise.all(good.slice(0, 2).map(readReport));
  const now = latest && !looksIncomplete(latest, previous ?? null) ? latest : previous;
  if (!now) throw new Error("The industry globe has no report to draw");
  const edge = new Date(Date.parse(now.date) - MONTH_DAYS * 86_400_000).toISOString().slice(0, 10);
  const monthAgo = good.find((date) => date <= edge);
  const before = monthAgo ? await readReport(monthAgo) : null;
  return layOutGlobe(now, before, () => new Promise((resolve) => setImmediate(resolve)));
}

/**
 * Every company with a reported short position, laid out on the industry globe. Held in one
 * shared entry until the next sync, because the packing takes a second or two. A failed read
 * throws, so it is never held.
 */
export function getIndustryGlobe(): Promise<IndustryGlobeData> {
  return sharedRead(["industry-globe", "v1"], REVALIDATE_SECONDS, readGlobe, shortsLatestCacheTags());
}
