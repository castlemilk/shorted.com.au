import { getTopShortsSummary } from "~/app/actions/getTopShorts";
import { getAvailableDates, getMarketByDateStrict } from "~/app/actions/market/getMarketByDate";
import { sharedRead } from "~/app/actions/shared-read";
import { shortsLatestCacheTags } from "~/app/actions/stockPageCache";
import { formatCompanyName } from "~/@/lib/company-name";
import { MAX_REGISTER_CHANGE } from "~/@/lib/uplift/home-shorts";
import { LEVEL_PERIODS, MOST_SHORTED, type ShortLevels } from "~/@/lib/uplift/short-levels";

/** The API's most for one call, and more than a report has held. */
const WHOLE_REPORT = 1000;
const REVALIDATE_SECONDS = 21_600;

/** The day after `months` before `day`, so that a report on the day itself counts. */
export function monthsBefore(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  // A month with fewer days ends on its last one, not early in the next.
  const last = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(date, last) + 1)).toISOString().slice(0, 10);
}

async function readReport(date: string) {
  const report = await getMarketByDateStrict(date, WHOLE_REPORT, 0);
  if (!report?.stocks?.length) throw new Error(`The short levels have no report for ${date}`);
  return new Map(
    report.stocks.map((stock) => [stock.productCode, { pct: stock.percentageShorted, issued: Number(stock.totalProductInIssue) || 0 }]),
  );
}

async function readLevels(): Promise<ShortLevels> {
  const [top, { dates }] = await Promise.all([getTopShortsSummary("1m", MOST_SHORTED), getAvailableDates(1)]);
  const asOf = dates[0];
  // The same companies as the list on the page, which leaves out what is not a company.
  if (!asOf || !top?.timeSeries?.length) throw new Error("The short levels have no companies");
  const earlier = await Promise.all(
    LEVEL_PERIODS.map(async ({ months }) => {
      const [date] = (await getAvailableDates(1, monthsBefore(asOf, months))).dates;
      if (!date) throw new Error(`The short levels have no report ${months} months before ${asOf}`);
      return date;
    }),
  );
  const [now, ...then] = await Promise.all([asOf, ...earlier].map(readReport));
  return {
    asOf,
    dates: earlier,
    rows: top.timeSeries.map(({ productCode: code, name, latestShortPosition }) => {
      const today = now!.get(code);
      return {
        code,
        name: formatCompanyName(name, code) || code,
        now: today?.pct ?? latestShortPosition,
        then: then.map((report) => {
          const before = report.get(code);
          const like = !before || !today?.issued || !before.issued || Math.abs(today.issued / before.issued - 1) <= MAX_REGISTER_CHANGE;
          return { pct: before?.pct ?? null, like };
        }),
      };
    }),
  };
}

/** Today's hundred most shorted and where each stood one, three, six and twelve months ago. */
export const getShortLevels = () =>
  sharedRead(["short-levels", "v1"], REVALIDATE_SECONDS, readLevels, shortsLatestCacheTags());
