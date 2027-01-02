import { homeRankings } from "~/app/actions/homeRankings";
import { getTopShortsData, getTopShortsSummary } from "~/app/actions/getTopShorts";
import { getMarketByDate } from "~/app/actions/market/getMarketByDate";
import { latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { isEligibleTopShortsInstrument } from "~/@/lib/top-shorts-filter";
import { KNOWN_INCOMPLETE, incompleteReports } from "~/@/lib/uplift/home-day";
import type { Company } from "~/@/lib/uplift/explore";
import {
  HOME_RANKED,
  MAX_REGISTER_CHANGE,
  rankedAgain,
  rowsOfRanking,
  seriesDates,
  toHomeRow,
  toHomeStock,
  type HomeFacts,
  type HomeRow,
} from "~/@/lib/uplift/home-shorts";
import { DAY_TOP, readTheDay } from "~/@/lib/uplift/read-the-day";
import { sectorOf } from "~/@/lib/uplift/sector-of";

/** Companies that come with their history. The browser reads the others when one is asked for. */
const FIRST_ROWS = 10;
/** Of a whole report: the hundred that are ranked, the funds between them, and some to spare. */
const REPORT_ROWS = 250;
const MONTH_DAYS = 28;
/** What keeps an industry in the headline: up to four reports, of the week before. */
const EARLIER = { reports: 4, days: 7 };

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
interface ReadReport {
  /** Most shorted first. */
  rows: { code: string; pct: number }[];
  sizes: Map<string, Size>;
  total: number;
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
    total: answer.totalCount,
    rows: companies.map((stock) => ({ code: stock.productCode, pct: stock.percentageShorted })),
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

/** The three figures a company's card adds to its line, from the newest report and one about a month before it. */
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

const dated = (row: HomeRow) => ({
  code: row.code,
  dates: seriesDates(row.series),
  values: row.series.values,
});

/** The most shorted codes in each of the few reports before the newest of `dates`. */
function topBefore(rows: readonly HomeRow[], dates: readonly string[]): string[][] {
  const histories = rows.map(dated).map(({ code, dates, values }) => ({
    code,
    on: new Map(dates.map((date, index) => [date, values[index]!])),
  }));
  const since = daysBefore(dates.at(-1) ?? "1970-01-08", EARLIER.days);
  const recent = dates.slice(-1 - EARLIER.reports, -1).filter((date) => date >= since);
  return recent.map((date) =>
    histories
      .filter(({ on }) => on.has(date))
      .sort((a, b) => b.on.get(date)! - a.on.get(date)!)
      .slice(0, DAY_TOP)
      .map(({ code }) => code),
  );
}

/**
 * Everything the home page shows from the ASIC reports, read once.
 *
 * Each part stands alone: a failed read leaves its part out, never a made-up figure. The
 * ranking follows the current home page's rules exactly (`homeRankings`): complete, all from
 * one report, or the dated last good copy. When that report looks incomplete the whole page is
 * drawn from the last full one, and says its date.
 */
export async function homeShorts() {
  const [quarter, summary] = await Promise.all([
    getTopShortsData("3m", HOME_RANKED, 0).catch(() => undefined),
    getTopShortsSummary("3m", HOME_RANKED).catch(() => undefined),
  ]);
  const series = quarter?.timeSeries?.filter((item) => item != null);
  const asicAsOf = latestAsicDataDate(series);
  const rankings = await homeRankings(series, asicAsOf);
  const newest = rankings ? isoInSydney.format(new Date(rankings.positionDate)) : null;

  const industries = new Map(
    (summary?.timeSeries ?? []).map((item) => [item.productCode, industryLabel(item.industry)]),
  );
  const raw = rowsOfRanking(rankings?.rows ?? [], series);
  const histories = raw.slice(0, DAY_TOP).map((item, index) => dated(toHomeRow(item, index + 1)));
  const leaveOut = [...new Set([...KNOWN_INCOMPLETE, ...incompleteReports(histories)])].sort();
  const read = raw.map((item, index) =>
    toHomeRow(item, index + 1, industries.get(item.productCode), leaveOut),
  );
  const dates = [...new Set(read.flatMap((row) => seriesDates(row.series)))].sort();
  const incomplete = newest !== null && leaveOut.includes(newest) && dates.length > 0;
  const asOf = incomplete ? dates.at(-1)! : newest;
  const ranked = incomplete ? rankedAgain(read) : read;

  const day = readTheDay(ranked, topBefore(ranked, dates));
  const companies = ranked.map((row, index): Company => ({
    ...(index < FIRST_ROWS ? row : toHomeStock(row)),
    sector: sectorOf(row.code, row.industry),
  }));

  let facts: Record<string, HomeFacts> = {};
  let reported: number | null = null;
  const now = asOf ? await readReport(asOf) : null;
  if (asOf && now) {
    reported = now.total || null;
    const monthAgo = dates.filter((date) => date <= daysBefore(asOf, MONTH_DAYS)).at(-1);
    facts = factsOf(now, monthAgo ? await readReport(monthAgo) : null);
  }

  return {
    asOf,
    asicAsOf,
    lastGood: rankings?.lastGood ?? false,
    /** Whether the newest report was left out, so that rows read later need their places from here. */
    incomplete,
    companies,
    leaveOut,
    day,
    facts,
    reported,
  };
}
