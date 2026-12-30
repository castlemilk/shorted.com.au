import { homeRankings } from "~/app/actions/homeRankings";
import { getTopShortsData, getTopShortsSummary } from "~/app/actions/getTopShorts";
import { getMarketByDate } from "~/app/actions/market/getMarketByDate";
import {
  getAvailableWeekSlugs,
  getEnhancedWeeklyReportData,
} from "~/app/actions/reports/getReportData";
import { latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { formatCompanyName } from "~/@/lib/company-name";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { isEligibleTopShortsInstrument } from "~/@/lib/top-shorts-filter";
import {
  KNOWN_INCOMPLETE,
  dayStory,
  incompleteReports,
  type DayStory,
  type Report,
} from "~/@/lib/uplift/home-day";
import {
  HOME_RANKED,
  MAX_REGISTER_CHANGE,
  rowsOfRanking,
  seriesDates,
  toHomeRow,
  toHomeStock,
  type HomeFacts,
  type HomeRow,
} from "~/@/lib/uplift/home-shorts";

/** Rows drawn in the HTML. The list loads the rest ten at a time, as they are asked for. */
const FIRST_ROWS = 10;
/** Of a whole report: the hundred that are ranked, the funds between them, and some to spare. */
const REPORT_ROWS = 250;
const MONTH_DAYS = 28;

const isoInSydney = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Australia/Sydney",
});

/** What a report says of a company beyond its short position. */
interface Size {
  issued: number;
  marketCap: number;
  days: number;
}
interface ReadReport extends Report {
  sizes: Map<string, Size>;
  total: number;
  previous: string;
}

/** One day's report, funds and debt left out as the ranking leaves them out. */
async function readReport(date: string): Promise<ReadReport | null> {
  const answer = await getMarketByDate(date, REPORT_ROWS, 0).catch(() => undefined);
  if (!answer?.stocks?.length) return null;
  // A fund whose company name does not say so is known by its type.
  const companies = answer.stocks.filter(
    (stock) => isEligibleTopShortsInstrument(stock) && !/^(etf|debt)$/i.test(stock.securityType ?? ""),
  );
  return {
    date,
    total: answer.totalCount,
    previous: answer.previousDate,
    rows: companies.map((stock) => ({
      code: stock.productCode,
      name: formatCompanyName(stock.name, stock.productCode) || stock.productCode,
      pct: stock.percentageShorted,
      issued: stock.totalProductInIssue,
      industry: industryLabel(stock.industry),
    })),
    sizes: new Map(
      companies.map((stock) => [
        stock.productCode,
        {
          issued: Number(stock.totalProductInIssue) || 0,
          marketCap: Number(stock.marketCap) || 0,
          days: Number(stock.daysToCover) || 0,
        },
      ]),
    ),
  };
}

/** The three figures a row opens to, from the newest report and one about a month before it. */
function factsOf(now: ReadReport, month: ReadReport | null): Record<string, HomeFacts> {
  const facts: Record<string, HomeFacts> = {};
  for (const { code, pct } of now.rows.slice(0, HOME_RANKED)) {
    const size = now.sizes.get(code)!;
    const then = month?.sizes.get(code);
    const fact: HomeFacts = {};
    if (size.days > 0) fact.days = Math.round(size.days * 10) / 10;
    if (size.marketCap > 0) fact.dollars = Math.round((size.marketCap * pct) / 100);
    // A split or a placement moves the price a share with no change in what the company is worth.
    if (
      size.marketCap > 0 &&
      then &&
      then.marketCap > 0 &&
      then.issued > 0 &&
      Math.abs(size.issued / then.issued - 1) <= MAX_REGISTER_CHANGE
    ) {
      const price = size.marketCap / size.issued / (then.marketCap / then.issued) - 1;
      fact.price = Math.round(price * 1000) / 10;
    }
    facts[code] = fact;
  }
  return facts;
}

const daysBefore = (date: string, days: number) =>
  new Date(Date.parse(date) - days * 86_400_000).toISOString().slice(0, 10);

/**
 * Everything the home page shows from the ASIC reports, read once.
 *
 * Each part stands alone: a failed read leaves its part out, never a made-up figure. The
 * ranking follows the current home page's rules exactly (`homeRankings`): complete, all from
 * one report, or the dated last good copy.
 */
export async function homeShorts() {
  const [quarter, summary] = await Promise.all([
    getTopShortsData("3m", HOME_RANKED, 0).catch(() => undefined),
    getTopShortsSummary("3m", HOME_RANKED).catch(() => undefined),
  ]);
  const series = quarter?.timeSeries?.filter((item) => item != null);
  const asicAsOf = latestAsicDataDate(series);
  const rankings = await homeRankings(series, asicAsOf);
  const asOf = rankings ? isoInSydney.format(new Date(rankings.positionDate)) : null;

  const industries = new Map(
    (summary?.timeSeries ?? []).map((item) => [item.productCode, industryLabel(item.industry)]),
  );
  const raw = rowsOfRanking(rankings?.rows ?? [], series);
  const top = raw.slice(0, 20).map((item, index) => toHomeRow(item, index + 1));
  const histories = top.map((row) => ({
    code: row.code,
    dates: seriesDates(row.series),
    values: row.series.values,
  }));
  // The newest report's own point stays: the list's figures are from it, and the story says it.
  const leaveOut = [...new Set([...KNOWN_INCOMPLETE, ...incompleteReports(histories)])]
    .filter((date) => date !== asOf)
    .sort();
  const ranked: HomeRow[] = raw.map((item, index) =>
    toHomeRow(item, index + 1, industries.get(item.productCode), leaveOut),
  );

  let story: DayStory | null = null;
  let facts: Record<string, HomeFacts> = {};
  let reported: number | null = null;
  const now = asOf ? await readReport(asOf) : null;
  if (asOf && now) {
    reported = now.total || null;
    const dates = [...new Set(histories.flatMap(({ dates }) => dates))].sort();
    const good = (date: string) => date < asOf && !leaveOut.includes(date);
    const monthAgo = dates.filter((date) => good(date) && date <= daysBefore(asOf, MONTH_DAYS)).at(-1);
    const [before, month] = await Promise.all([
      reportBefore(now.previous, leaveOut),
      monthAgo ? readReport(monthAgo) : null,
    ]);
    story = dayStory(now, before ?? undefined, month ?? undefined);
    facts = factsOf(now, month);
  }

  return {
    asOf,
    asicAsOf,
    lastGood: rankings?.lastGood ?? false,
    rows: ranked.slice(0, FIRST_ROWS),
    stocks: ranked.map(toHomeStock),
    leaveOut,
    story,
    facts,
    reported,
  };
}

/** The newest report from `date` back that is not one to leave out. */
async function reportBefore(date: string, leaveOut: readonly string[]): Promise<ReadReport | null> {
  let at = date;
  for (let tries = 0; at && tries < 5; tries += 1) {
    const report = await readReport(at);
    if (!report || !leaveOut.includes(at)) return report;
    at = report.previous;
  }
  return null;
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
