import "~/styles/uplift/tools2.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getShortStatistics } from "~/app/actions/getShortStatistics";
import { formatAudLong, formatAudShort } from "~/app/statistics/format";
import { metadata as current } from "~/app/statistics/page";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { EmbedDialog } from "~/@/components/ui/embed-dialog";
import { fixed, shortDate } from "~/@/components/uplift/format";
import { BarList } from "~/@/components/uplift/page/bar-list";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import {
  Callout,
  ChartCard,
  Section,
  SectorIcon,
  TextLink,
} from "~/@/components/uplift/primitives";
import { DollarTable, MoverTable } from "~/@/components/uplift/stocks/dollar-tables";
import { siteConfig } from "~/@/config/site";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { createSlug } from "~/@/lib/industry-slug";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/statistics` in the uplift. The current one is app/statistics/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "ASX Short Selling Statistics — Shorted.com.au",
});

// As app/statistics/page.tsx.
export const revalidate = 21600;

const URL = `${siteConfig.url}/statistics`;

export default async function StatisticsPage() {
  const stats = await getShortStatistics();
  if (!stats) await bailOnEmptyRender();
  const asOf = stats ? shortDate(stats.asOfDate, true) : "";
  const industries = [...(stats?.industries ?? [])].sort((a, b) => b.avgShortPct - a.avgShortPct);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Short Selling Statistics", url: URL },
        ]}
      />
      <DatasetStructuredData
        datasetInfo={{
          name: "ASX Aggregate Short Selling Statistics",
          description:
            "Market-wide short selling statistics for the Australian Securities Exchange: total dollar value of short positions, bank basket, sector totals, and 4-week movers. Derived from official ASIC daily short position reports.",
          url: URL,
          dateModified: stats?.asOfDate,
        }}
      />
      <LLMMeta
        title="ASX Short Selling Statistics — Aggregate Short Interest"
        description="Total dollars short-sold on the ASX, big-four bank short basket, sector totals, and short interest movers, computed daily from official ASIC data (T+4)."
        keywords={[
          "ASX short selling statistics",
          "total short positions ASX",
          "ASX short interest total",
          "bank short positions Australia",
        ]}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={stats?.asOfDate}
      />

      <PageHead
        kicker="Statistics"
        title="ASX short selling statistics"
        lead={
          stats ? (
            <>
              <strong>{formatAudLong(stats.totalDollarsShorted)}</strong> is currently short-sold across{" "}
              <strong>{stats.stockCount}</strong> ASX-listed companies, as of{" "}
              <time dateTime={stats.asOfDate}>{asOf}</time>, based on official ASIC short position
              reports. Short positions against the big four banks (ANZ, CBA, NAB, WBC) total{" "}
              <strong>{formatAudLong(stats.bankBasketTotal)}</strong>.
            </>
          ) : (
            "Live aggregate short-interest statistics for the Australian Securities Exchange: total dollars shorted, bank basket and sector totals, computed daily from official ASIC short position reports. Data is temporarily unavailable; it refreshes automatically."
          )
        }
      />

      {stats && (
        <>
          <FigureStrip
            label="Headline statistics"
            items={[
              {
                label: "Total sold short",
                value: formatAudShort(stats.totalDollarsShorted),
                sub: `Across ${stats.stockCount} stocks`,
              },
              {
                label: "Bank basket",
                value: formatAudShort(stats.bankBasketTotal),
                sub: "ANZ, CBA, NAB, WBC",
                logos: ["ANZ", "CBA", "NAB", "WBC"],
              },
              {
                label: "Average short interest",
                value: fixed(stats.avgShortPct, 2),
                unit: "%",
                sub: "Mean across shorted stocks",
              },
              {
                label: "Heavily shorted",
                value: String(stats.stocksAbove10Pct),
                sub: `10% or more short (${stats.stocksAbove5Pct} at 5% or more)`,
              },
            ]}
          />

          <div className="sh-cols">
            <ChartCard
              id="crowding"
              title="How crowded the market is"
              sub="Stocks by the share of the company sold short."
              foot={`Source: ASIC, ${stats.stockCount} stocks reported for ${asOf}.`}
            >
              <BarList
                label="Stocks by short interest"
                mark="10"
                items={[
                  { key: "0", name: "Under 5%", value: stats.stockCount - stats.stocksAbove5Pct },
                  { key: "5", name: "5% to 10%", value: stats.stocksAbove5Pct - stats.stocksAbove10Pct },
                  { key: "10", name: "10% or more", value: stats.stocksAbove10Pct },
                ].map((bin) => ({ ...bin, text: bin.value }))}
              />
            </ChartCard>
            <ChartCard
              id="by-average"
              title="Average by industry"
              sub="The six industries with the highest average short interest."
              foot={`Source: ASIC, ${asOf}.`}
            >
              <div className="sh-t2-bars">
                <BarList
                  label="Average short interest by industry"
                  items={industries.slice(0, 6).map(({ industry, avgShortPct }) => ({
                    key: industry,
                    name: (
                      <>
                        <SectorIcon industry={industry} size={20} />
                        <span>{industry}</span>
                      </>
                    ),
                    value: avgShortPct,
                    text: `${fixed(avgShortPct, 2)}%`,
                  }))}
                />
              </div>
            </ChartCard>
          </div>

          <Section
            id="top-dollars"
            title="Largest short positions by dollar value"
            sub={
              <>
                Ranked by estimated dollar value (short % × market capitalisation). See the{" "}
                <TextLink href="/top">full most-shorted rankings</TextLink> for the percentage view.
              </>
            }
          >
            <DollarTable
              rows={stats.topByDollars}
              caption={`The ten largest short positions on the ASX in dollars, ${asOf}`}
            />
          </Section>

          <section className="sh-section" aria-labelledby="bank-basket">
            <div className="sh-section-head">
              <div>
                <h2 id="bank-basket">The bank short basket</h2>
                <p className="sh-section-sub">
                  Dollar value of reported short positions against Australia’s big four banks, the
                  market’s highest-profile macro short.
                </p>
              </div>
              <EmbedDialog target={{ kind: "basket", basket: "banks" }} />
            </div>
            <DollarTable
              rows={stats.bankBasket}
              caption={`Short positions against ANZ, CBA, NAB and WBC, ${asOf}`}
            />
          </section>

          <Section
            id="sector-totals"
            title="Short interest by sector"
            action={{ href: "/industry", label: "All industries" }}
          >
            <div className="sh-table-wrap">
              <table className="sh-table">
                <caption>Dollar value of short positions by industry, largest first, {asOf}.</caption>
                <thead>
                  <tr>
                    <th scope="col">Industry</th>
                    <th scope="col" className="is-num is-wide">
                      Stocks
                    </th>
                    <th scope="col" className="is-num">
                      Average short
                    </th>
                    <th scope="col" className="is-num">
                      Sold short
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {stats.industries.map(({ industry, stockCount, avgShortPct, dollarsShorted }) => (
                    <tr key={industry}>
                      <th scope="row">
                        <span className="sh-iconcell">
                          <SectorIcon industry={industry} size={24} />
                          {industryLabel(industry) ? (
                            <TextLink href={`/industry/${createSlug(industry)}`}>{industry}</TextLink>
                          ) : (
                            industry
                          )}
                        </span>
                      </th>
                      <td className="is-num is-wide">{stockCount}</td>
                      <td className="is-num">{fixed(avgShortPct, 2)}%</td>
                      <td className="is-num">{formatAudShort(dollarsShorted)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section id="movers" title="Biggest 4-week moves in short interest">
            <div className="sh-cols">
              <MoverTable title="Shorts building" rows={stats.risers} />
              <MoverTable title="Shorts covering" rows={stats.fallers} />
            </div>
          </Section>

          {/* The page's own anchor for a citation. */}
          <div id="cite" className="sh-t2-anchor">
            <Callout kicker="For journalists and researchers" title="Citing these figures">
              <p>
                You are welcome to cite this page. Suggested attribution:{" "}
                <em>
                  “According to Shorted.com.au, {formatAudLong(stats.totalDollarsShorted)} was short-sold
                  across the ASX as of {asOf}, including {formatAudLong(stats.bankBasketTotal)} against the
                  big four banks.”
                </em>
              </p>
              <p>
                Please link to <span className="sh-mono">https://shorted.com.au/<wbr />statistics</span>. For
                historical series, methodology and API access see the{" "}
                <TextLink href="/data">open data hub</TextLink>; for media enquiries email{" "}
                <a className="sh-lnk" href="mailto:ben@shorted.com.au">
                  ben@shorted.com.au
                </a>
                .
              </p>
            </Callout>
          </div>
        </>
      )}

      <Section id="methodology" title="Methodology">
        <div className="sh-prose">
          <p>
            Every trading day ASIC publishes aggregate reported short positions for ASX-listed
            securities with a four trading-day lag (T+4). The dollar value of a stock’s short position
            is estimated as its reported short percentage multiplied by its market capitalisation: both
            derive from the same issued-share count, so the product equals shares sold short × latest
            price. Totals cover equities only (ETFs and debt securities are excluded)
            {stats && stats.excludedCount > 0 && (
              <>
                {" "}
                and omit {stats.excludedCount} stocks with reported shorts but no market-capitalisation
                data
              </>
            )}
            . Figures refresh daily when new ASIC data lands.
          </p>
          <p>
            Explore the underlying data: <TextLink href="/top">most shorted stocks</TextLink>,{" "}
            <TextLink href="/battlegrounds">short squeeze candidates</TextLink>,{" "}
            <TextLink href="/scans">short interest scans</TextLink>,{" "}
            <TextLink href="/screener">screener</TextLink>,{" "}
            <TextLink href="/reports">weekly reports</TextLink> and{" "}
            <TextLink href="/data">downloads and API</TextLink>.
          </p>
        </div>
      </Section>
    </main>
  );
}
