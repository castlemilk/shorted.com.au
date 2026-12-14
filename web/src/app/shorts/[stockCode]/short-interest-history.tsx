import { comparisonNote, describeShortMove, trailingComparison } from "~/@/lib/stocks/short-comparison";
import { shortPercentFigure } from "~/@/lib/stocks/short-percent";
import {
  getDailyShortSeries,
  reportDate,
} from "~/app/actions/getDailyShortSeries";
import { getShortRank } from "~/app/actions/getShortRank";

function fmtDelta(d: number | null): string {
  if (d === null) return "—";
  if (Math.abs(d).toFixed(2) === "0.00") return "0.00pp";
  const sign = d > 0 ? "+" : "";
  return `${sign}${d.toFixed(2)}pp`;
}

// Report dates are calendar dates held at midnight UTC; formatted in the
// server's own zone, one west of UTC would name the previous day's month.
function fmtMonthYear(d: Date): string {
  return d.toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * Server-rendered short-interest history summary + FAQ. This is the page's
 * crawlable substance: trend deltas, all-time extremes, and rank give
 * search engines and AI answer engines self-contained quotable facts that
 * the JS-rendered charts can't provide.
 *
 * Every figure is computed from each ASIC report (the daily series), as the
 * provenance paragraph says. The chart's MAX series is weekly means, and
 * figures taken from it were wrong in a way nothing flagged: the "current
 * level" was a week's average, extremes were flattened into their weeks, and
 * changes were measured between two means.
 *
 * No FAQPage structured data on purpose — Google restricted FAQ rich
 * results to government/health sites in 2023; visible text is what counts.
 */
export async function ShortInterestHistory({
  stockCode,
  companyName,
}: {
  stockCode: string;
  companyName: string;
}) {
  const [series, rankInfo] = await Promise.all([
    getDailyShortSeries(stockCode),
    getShortRank(stockCode),
  ]);

  const latest = series.at(-1);
  if (!latest || !Number.isFinite(latest.pct) || latest.pct < 0) return null;
  const current = shortPercentFigure(latest.pct) ?? "0.00%";
  const thirty = trailingComparison(stockCode, series, 30);
  const ninety = trailingComparison(stockCode, series, 90);
  const year = trailingComparison(stockCode, series, 365);
  let high = latest;
  let low = latest;
  for (const point of series) {
    if (point.pct > high.pct) high = point;
    if (point.pct < low.pct) low = point;
  }
  const firstYear = reportDate(series[0]!).getUTCFullYear();
  const highLabel = shortPercentFigure(high.pct) ?? "0.00%";
  const lowLabel = shortPercentFigure(low.pct) ?? "0.00%";

  return (
    // No card chrome of its own — the page wraps this in a bordered card that
    // already provides the border/background (double-boxing otherwise).
    <section aria-label={`${stockCode} short interest history`}>
      <h2 className="text-lg md:text-xl font-semibold tracking-tight">
        {stockCode} Short Interest History
      </h2>
      <dl className="mt-4 grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">30-day change</dt>
          <dd className="font-semibold text-base">{fmtDelta(thirty.change)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">90-day change</dt>
          <dd className="font-semibold text-base">{fmtDelta(ninety.change)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">1-year change</dt>
          <dd className="font-semibold text-base">{fmtDelta(year.change)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">All-time high</dt>
          <dd className="font-semibold text-base">
            {highLabel}{" "}
            <span className="font-normal text-muted-foreground">
              ({fmtMonthYear(reportDate(high))})
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">All-time low</dt>
          <dd className="font-semibold text-base">
            {lowLabel}{" "}
            <span className="font-normal text-muted-foreground">
              ({fmtMonthYear(reportDate(low))})
            </span>
          </dd>
        </div>
      </dl>

      <div className="mt-6 space-y-4 text-sm md:text-base">
        <div>
          <h3 className="font-semibold">How does {stockCode} rank by short interest?</h3>
          <p className="mt-1 text-muted-foreground leading-relaxed">
            {companyName} has {current} of shares on issue reported short
            {rankInfo && latest.pct > 0
              ? `, ranking #${rankInfo.rank} of ${rankInfo.total} ASX securities with reported short positions`
              : ""}
            . A reported position alone cannot predict the share price.
          </p>
        </div>
        <div>
          <h3 className="font-semibold">
            How has {stockCode}&apos;s short interest changed recently?
          </h3>
          <p className="mt-1 text-muted-foreground leading-relaxed">
            {thirty.change === null
              ? comparisonNote(thirty.reason, "30-day")
              : `Over the past 30 days ${companyName}'s short interest has ${describeShortMove(thirty.change)}.`}{" "}
            {ninety.change !== null && `Over 90 days it has ${describeShortMove(ninety.change)}. `}
            The current level is {current} of shares on issue as of{" "}
            <time dateTime={latest.date}>{reportDate(latest).toLocaleDateString("en-AU", {
              day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
            })}</time>.
          </p>
        </div>
        <div>
          <h3 className="font-semibold">
            What is the highest {stockCode}&apos;s short interest has been?
          </h3>
          <p className="mt-1 text-muted-foreground leading-relaxed">
            Since {firstYear}, {companyName}&apos;s short interest peaked at{" "}
            {highLabel} in {fmtMonthYear(reportDate(high))} and
            bottomed at {lowLabel} in{" "}
            {fmtMonthYear(reportDate(low))}.
          </p>
        </div>
        <div>
          <h3 className="font-semibold">Where does this data come from?</h3>
          <p className="mt-1 text-muted-foreground leading-relaxed">
            All figures are sourced from daily ASIC short position reports,
            published with a four trading-day (T+4) delay. Shorted aggregates
            the full history since {firstYear}. See our{" "}
            <a href="/methodology" className="underline hover:no-underline">
              methodology
            </a>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
