import { homeRankings } from "~/app/actions/homeRankings";
import { getTopShortsData, getTopShortsSummary } from "~/app/actions/getTopShorts";
import { getMarketByDate } from "~/app/actions/market/getMarketByDate";
import {
  getAvailableWeekSlugs,
  getEnhancedWeeklyReportData,
} from "~/app/actions/reports/getReportData";
import { latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { industryLabel } from "~/@/lib/industry-placeholder";
import {
  HOME_RANKED,
  biggestMoves,
  toHomeRow,
  toHomeStock,
  type HomeRow,
} from "~/@/lib/uplift/home-shorts";

/** Rows drawn in the HTML. The list loads the rest ten at a time, as it is scrolled. */
const FIRST_ROWS = 10;

const isoInSydney = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Australia/Sydney",
});

/**
 * Everything the home page shows from the ASIC reports, read once.
 *
 * Each part stands alone: a failed read leaves its part out, never a made-up figure. The
 * ranking follows the current home page's rules exactly (`homeRankings`): complete, all from
 * one report, or the dated last good copy.
 */
export async function homeShorts() {
  const [quarter, month, summary] = await Promise.all([
    getTopShortsData("3m", HOME_RANKED, 0).catch(() => undefined),
    getTopShortsData("1m", HOME_RANKED, 0).catch(() => undefined),
    getTopShortsSummary("3m", HOME_RANKED).catch(() => undefined),
  ]);
  const series = quarter?.timeSeries?.filter((item) => item != null);
  const asicAsOf = latestAsicDataDate(series);
  const rankings = await homeRankings(series, asicAsOf);
  const asOf = rankings ? isoInSydney.format(new Date(rankings.positionDate)) : null;

  const industries = new Map(
    (summary?.timeSeries ?? []).map((item) => [item.productCode, industryLabel(item.industry)]),
  );
  const ranked: HomeRow[] = (
    rankings && !rankings.lastGood && series ? series : (rankings?.rows ?? [])
  ).map((item, index) => toHomeRow(item, index + 1, industries.get(item.productCode)));

  const monthRows = (month?.timeSeries ?? [])
    .filter((item) => item != null)
    .map((item, index) => toHomeRow(item, index + 1));
  const moves = biggestMoves(monthRows);
  const monthDates = monthRows
    .flatMap(({ series: { start } }) => (start ? [start] : []))
    .sort();

  const report = asOf
    ? await getMarketByDate(asOf, 50, 0).catch(() => undefined)
    : undefined;

  return {
    asOf,
    asicAsOf,
    lastGood: rankings?.lastGood ?? false,
    rows: ranked.slice(0, FIRST_ROWS),
    stocks: ranked.map(toHomeStock),
    /** Only when the last of the ranked stocks is under it is the count complete. */
    aboveTen:
      ranked.length >= FIRST_ROWS && ranked.at(-1)!.pct < 10
        ? ranked.filter(({ pct }) => pct >= 10).length
        : null,
    reported: report?.totalCount ?? null,
    moves,
    movesFrom: monthDates[0] ?? null,
  };
}

/** The newest weekly report that has been written, of the last three weeks. */
export async function latestWeeklyReport() {
  const slugs = (await getAvailableWeekSlugs()).slice(0, 3);
  const reports = await Promise.all(slugs.map((slug) => getEnhancedWeeklyReportData(slug)));
  for (const [index, report] of reports.entries()) {
    const slug = slugs[index];
    if (slug && report?.headline) return { slug, report };
  }
  return null;
}
