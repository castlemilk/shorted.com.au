import "~/styles/uplift/markets.css";
import { bailOnEmptyRender, skipForBuild } from "~/app/actions/config";
import { getTopShortsData, getTopShortsSummary } from "~/app/actions/getTopShorts";
import { getAvailableDates } from "~/app/actions/market/getMarketByDate";
import { metadata as current } from "~/app/market/page";
import { latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { fixed, shortDate } from "~/@/components/uplift/format";
import { GoDeeper } from "~/@/components/uplift/markets/go-deeper";
import { IndustryMap } from "~/@/components/uplift/markets/industry-map";
import { ReportDays } from "~/@/components/uplift/markets/report-days";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, Section } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { inView, toTopStock } from "~/@/lib/uplift/top-stocks";

/** `/market` in the uplift: the market by industry, and every day's report. */

export const metadata = withShareImage(current, { alt: "ASX Market Snapshot" });

// As app/market/page.tsx.
export const revalidate = 21600;

const RANKED = 100;

export default async function MarketPage() {
  const skip = skipForBuild();
  const [days, top, summary] = await Promise.all([
    skip
      ? undefined
      : getAvailableDates(90).catch((error: unknown) => {
          console.error("Failed to fetch available dates:", error);
          return undefined;
        }),
    skip ? undefined : getTopShortsData("1m", RANKED, 0).catch(() => undefined),
    skip ? undefined : getTopShortsSummary("1m", RANKED).catch(() => undefined),
  ]);
  const dates = days?.dates ?? [];
  const newest = dates[0];
  const series = top?.timeSeries?.filter((item) => item != null) ?? [];
  // Either part missing is not baked in for the whole window.
  if (dates.length === 0 || series.length === 0) await bailOnEmptyRender();

  const industries = new Map(
    (summary?.timeSeries ?? []).map((item) => [item.productCode, industryLabel(item.industry)]),
  );
  const stocks = series.map((item, index) =>
    toTopStock(item, index + 1, industries.get(item.productCode)),
  );
  const reported = latestAsicDataDate(series);
  const asOf = reported ? shortDate(isoDay(reported), true) : "the latest day";
  const compared = stocks.filter(({ change }) => change !== null);
  const rose = inView(compared, "rose").filter(({ change }) => change! >= 0.01);
  const fell = inView(compared, "fell").filter(({ change }) => change! <= -0.01);
  const aboveTen = stocks.filter(({ pct }) => pct > 10);
  const average = stocks.reduce((sum, { pct }) => sum + pct, 0) / (stocks.length || 1);

  return (
    <main id="content" className="sh-page sh-page--flat sh-markets">
      {dates.length === 0 && <span hidden data-isr-shell="empty" />}
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Market", url: `${siteConfig.url}/market` },
        ]}
      />
      <PageHead
        kicker="Markets"
        title="The market, through the short book"
        lead="ASX short positions by industry and by trading day, from official ASIC data."
        actions={
          <>
            {newest && (
              <ButtonLink href={`/market/${newest}`} variant="primary" iconRight="arrow-right">
                {`Report for ${shortDate(newest)}`}
              </ButtonLink>
            )}
            <ButtonLink href="/market-moves" icon="news">
              Market moves
            </ButtonLink>
            <ButtonLink href="/reports" icon="report">
              Weekly reports
            </ButtonLink>
          </>
        }
      />

      {stocks.length > 0 && (
        <>
          <FigureStrip
            label={`The ${stocks.length} most shorted stocks in figures`}
            items={[
              {
                label: "Average short position",
                value: fixed(average, 2),
                unit: "%",
                sub: `The ${stocks.length} most shorted stocks`,
              },
              {
                label: "Rose in a month",
                value: String(rose.length),
                sub: `Of ${compared.length} that can be compared`,
                logos: rose.map(({ code }) => code),
              },
              {
                label: "Fell in a month",
                value: String(fell.length),
                sub: `Of ${compared.length} that can be compared`,
                logos: fell.map(({ code }) => code),
              },
              {
                label: "Above 10% short",
                value: String(aboveTen.length),
                sub: `Stocks, ${asOf} report`,
                logos: aboveTen.map(({ code }) => code),
                href: "/top",
              },
            ]}
          />
          {industries.size > 0 && <IndustryMap stocks={stocks} asOf={asOf} period="1 month" />}
        </>
      )}

      <Section
        id="reports-by-day"
        title="Every report by day"
        sub={
          days?.earliestDate && days.latestDate
            ? `A snapshot of each trading day. Data runs from ${shortDate(days.earliestDate, true)} to ${shortDate(days.latestDate, true)}, and these are the latest ${dates.length} days. A weekend, a public holiday and the last four trading days have no report.`
            : undefined
        }
      >
        {dates.length > 0 ? (
          <ReportDays dates={dates} />
        ) : (
          <p className="sh-muted">
            The list of days did not load. It is refreshed every day, so please try again shortly.
          </p>
        )}
      </Section>

      <GoDeeper />
      <div className="sh-kept">
        <DigestSubscribeStrip context="market" />
      </div>
    </main>
  );
}

// ASIC dates a report at midnight in Sydney or UTC; eleven hours on, both are on its own day.
const isoDay = (date: Date) => new Date(date.getTime() + 11 * 3_600_000).toISOString().slice(0, 10);
