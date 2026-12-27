import { Suspense } from "react";
import "~/styles/uplift/home.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getTopShortsData, getTopShortsSummary } from "~/app/actions/getTopShorts";
import { generateMetadata as current } from "~/app/top/page";
import { latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { getLatestWeeklyReport } from "~/@/components/reports/latest-weekly-report-link";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { fixed, shortDate } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import {
  ButtonLink,
  Callout,
  Section,
  SectorIcon,
  TextLink,
} from "~/@/components/uplift/primitives";
import { Ranking } from "~/@/components/uplift/top/ranking";
import { siteConfig } from "~/@/config/site";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { createSlug } from "~/@/lib/industry-slug";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { byIndustry, sentiment, toTopStock } from "~/@/lib/uplift/top-stocks";

/** `/top` in the uplift: the hundred most shorted stocks. The current one is app/top/page.tsx. */

export async function generateMetadata() {
  return withShareImage(await current(), { alt: "Most Shorted ASX Stocks — Shorted.com.au" });
}

// As app/top/page.tsx: refreshed by the daily ASIC sync, with a day as the backstop.
export const revalidate = 86400;

const RANKED = 100;
const URL = `${siteConfig.url}/top`;

export default async function TopPage() {
  const [data, summary] = await Promise.all([
    getTopShortsData("3m", RANKED, 0).catch(() => undefined),
    getTopShortsSummary("3m", RANKED).catch(() => undefined),
  ]);
  const series = data?.timeSeries?.filter((item) => item != null) ?? [];
  if (series.length === 0) await bailOnEmptyRender();
  const industries = new Map(
    (summary?.timeSeries ?? []).map((item) => [item.productCode, industryLabel(item.industry)]),
  );
  const stocks = series.map((item, index) =>
    toTopStock(item, index + 1, industries.get(item.productCode)),
  );
  // The date of the newest report in the rows. Without one, nothing on the page is dated.
  const newest = latestAsicDataDate(series);
  const asOf = newest ? shortDate(isoDay(newest), true) : "the latest day";
  const average = stocks.length ? stocks.reduce((sum, { pct }) => sum + pct, 0) / stocks.length : 0;
  const mood = sentiment(average);
  const first = stocks[0];
  const aboveTen = stocks.filter(({ pct }) => pct > 10);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Top Shorted Stocks", url: URL },
        ]}
      />
      <ItemListStructuredData
        name="Top 20 Most Shorted ASX Stocks"
        description="Live rankings of the top 20 most shorted stocks on the Australian Securities Exchange, updated daily from official ASIC short position data."
        items={stocks.slice(0, 20).map(({ code, name, pct, rank }) => ({
          name: `${code} - ${name}`,
          url: `${siteConfig.url}/shorts/${code}`,
          description: `${code} has a short position of ${pct.toFixed(2)}% (Rank #${rank})`,
        }))}
      />
      <DatasetStructuredData
        datasetInfo={{
          name: "Top 100 Most Shorted ASX Stocks",
          description:
            "Daily rankings of the most shorted stocks on the Australian Securities Exchange, sourced from official ASIC short position reports.",
          url: URL,
          dateModified: newest?.toISOString(),
        }}
      />

      <PageHead
        kicker="Shorts"
        title="Most shorted ASX stocks"
        lead={
          <>
            The top 100 short positions on the ASX, ranked by the share of the company sold short.
            {newest && (
              <>
                {" "}
                ASIC report for <time dateTime={isoDay(newest)}>{asOf}</time>, published four trading
                days later.
              </>
            )}
          </>
        }
        actions={
          <>
            <ButtonLink href="/shorts" icon="list">
              All positions
            </ButtonLink>
            <ButtonLink href="/screener" icon="filter">
              Screener
            </ButtonLink>
          </>
        }
      />

      {first && (
        <FigureStrip
          label="The top 100 in figures"
          items={[
            {
              label: "Highest",
              value: fixed(first.pct, 2),
              unit: "%",
              stock: first,
              trend: first.trend,
              href: `/shorts/${first.code}`,
            },
            { label: "Average", value: fixed(average, 2), unit: "%", sub: "Across the top 100" },
            {
              label: "Above 10% short",
              value: String(aboveTen.length),
              sub: "Of the top 100",
              logos: aboveTen.map(({ code }) => code),
            },
            { label: "Sentiment", value: String(mood.value), unit: "/ 100", sub: `${mood.label}, from the average` },
          ]}
        />
      )}

      {stocks.length > 0 ? (
        <div data-public-document="top-shorts-v1">
          <Ranking stocks={stocks} asOf={asOf} />
        </div>
      ) : (
        <p>The ranking did not load. It is refreshed every day, so please try again shortly.</p>
      )}

      {stocks.length > 0 && (
        <Section
          id="by-industry"
          title="By industry"
          sub="Where the hundred sit. The average is of the stocks in the ranking, not of the whole industry."
          action={{ href: "/industry", label: "All industries" }}
        >
          <div className="sh-table-wrap">
            <table className="sh-table">
              <thead>
                <tr>
                  <th scope="col">Industry</th>
                  <th scope="col" className="is-num">
                    Stocks
                  </th>
                  <th scope="col" className="is-num">
                    Average
                  </th>
                  <th scope="col" className="is-num">
                    Highest
                  </th>
                  <th scope="col" className="is-wide">
                    Most shorted in it
                  </th>
                </tr>
              </thead>
              <tbody>
                {byIndustry(stocks).map((group) => (
                  <tr key={group.name}>
                    <th scope="row">
                      <span className="sh-iconcell">
                        <SectorIcon industry={group.name} size={24} />
                        {industryLabel(group.name) && group.name !== "Not classified" ? (
                          <TextLink href={`/industry/${createSlug(group.name)}`}>{group.name}</TextLink>
                        ) : (
                          group.name
                        )}
                      </span>
                    </th>
                    <td className="is-num">{group.stocks.length}</td>
                    <td className="is-num">{fixed(group.average, 2)}%</td>
                    <td className="is-num">{fixed(group.stocks[0]?.pct, 2)}%</td>
                    <td className="is-wide">
                      <span className="sh-codes">
                        {group.stocks.slice(0, 8).map(({ code }) => (
                          <TextLink key={code} href={`/shorts/${code}`}>
                            {code}
                          </TextLink>
                        ))}
                        {group.stocks.length > 8 && <span>and {group.stocks.length - 8} more</span>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      <Section id="about-short-interest" title="About ASX short interest data">
        <div className="sh-prose">
          <p>
            Short interest measures the percentage of a company&apos;s issued shares that have been sold
            short and not yet covered. Every trading day, ASIC aggregates the short positions reported by
            institutional investors and publishes them with a four trading-day delay (T+4), so the
            rankings above always reflect the most recent official report. Shorted tracks these positions
            for every ASX-listed security, with full history back to 2010.
          </p>
          <p>
            A high short percentage signals that professional investors are positioned for the price to
            fall, but heavily shorted stocks can also snap upward violently when shorts rush to cover.
            Track those setups on the{" "}
            <TextLink href="/battlegrounds">short squeeze candidates radar</TextLink>, see market-wide
            totals on the <TextLink href="/statistics">ASX short selling statistics</TextLink> page, or
            dig into any ticker&apos;s full short interest history via the rankings above.
          </p>
          <p>
            New to shorting? <TextLink href="/learn/how-to-short-the-asx">How to short the ASX</TextLink>{" "}
            covers brokers, instruments and costs, and the{" "}
            <TextLink href="/reports">weekly short selling reports</TextLink> analyse each week&apos;s
            biggest moves. Raw data downloads and the free API live on the{" "}
            <TextLink href="/data">open data hub</TextLink>.
          </p>
        </div>
      </Section>

      {/* Streamed: a slow report list never holds up the ranking. */}
      <Suspense fallback={null}>
        <ThisWeek />
      </Suspense>
      <div className="sh-kept">
        <DigestSubscribeStrip context="top" />
      </div>
    </main>
  );
}

async function ThisWeek() {
  const report = await getLatestWeeklyReport();
  if (!report) return null;
  return (
    <Callout kicker="This week’s report" title={report.headline || report.weekTitle}>
      <p>{report.anchor}, with the macro and company news behind the moves.</p>
      <p className="sh-actions">
        <ButtonLink href={report.href} variant="primary" iconRight="arrow-right">
          Read the report
        </ButtonLink>
        <ButtonLink href="/reports">All reports</ButtonLink>
      </p>
    </Callout>
  );
}

// ASIC dates a report at midnight in Sydney or UTC; eleven hours on, both are on its own day.
const isoDay = (date: Date) => new Date(date.getTime() + 11 * 3_600_000).toISOString().slice(0, 10);
