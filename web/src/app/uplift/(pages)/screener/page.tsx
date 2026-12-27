import { Suspense } from "react";
import "~/styles/uplift/list-pages.css";
import { getTopShortsData } from "~/app/actions/getTopShorts";
import { metadata as current } from "~/app/screener/page";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { fixed } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { StockCell } from "~/@/components/uplift/page/stock-cell";
import { ButtonLink, SectorIcon, TextLink } from "~/@/components/uplift/primitives";
import { Screener } from "~/@/components/uplift/screener/screener";
import { siteConfig } from "~/@/config/site";
import { formatCompanyName } from "~/@/lib/company-name";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/screener` in the uplift. The current one is app/screener/page.tsx. */

export const revalidate = 3600;
export const metadata = withShareImage(current, { alt: "ASX Short Selling Screener" });

const URL = `${siteConfig.url}/screener`;
const webApplication = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "ASX Stock Screener",
  description:
    "Screen ASX stocks by short interest, price changes, director trades, and news sentiment using official ASIC data.",
  url: URL,
  applicationCategory: "FinanceApplication",
  operatingSystem: "All",
  offers: { "@type": "Offer", price: "0", priceCurrency: "AUD" },
  provider: { "@type": "Organization", name: siteConfig.name, url: siteConfig.url },
};

export default function ScreenerPage() {
  return (
    <main id="content" className="sh-page sh-page--flat sh-lists">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Stock Screener", url: URL },
        ]}
      />
      <JsonLd data={webApplication} />
      <PageHead
        kicker="Screener"
        title="ASX short interest screener"
        lead="Filter ASX-listed stocks by short interest, price moves, director trades and news sentiment. Start from a preset to find short squeeze candidates, dividend stocks under pressure or hard to cover positions. The data is from official ASIC short position reports, updated daily, four trading days behind."
        actions={
          <>
            <ButtonLink href="/alerts" icon="alert">
              Set an alert
            </ButtonLink>
            <ButtonLink href="/top" icon="list">
              Most shorted
            </ButtonLink>
          </>
        }
      />
      <Suspense fallback={<div className="sh-card sh-scr-wait" aria-busy="true" />}>
        <Screener>
          <Suspense fallback={null}>
            <MostShorted />
          </Suspense>
        </Screener>
      </Suspense>
      <div className="sh-kept">
        <DigestSubscribeStrip context="screener" />
      </div>
    </main>
  );
}

/** What the page shows before a search, in the HTML: the read the current page's fallback makes. */
async function MostShorted() {
  const data = await getTopShortsData("1m", 20, 0).catch(() => undefined);
  // An answer with no rows arrives as plain JSON without the list.
  const stocks = data?.timeSeries?.slice(0, 20) ?? [];
  if (stocks.length === 0) return null;
  // Not every source of this read names the industry.
  const classified = stocks.some((stock) => industryLabel(stock.industry));
  return (
    <section className="sh-section" aria-labelledby="screener-start">
      <div>
        <h2 id="screener-start">ASX stocks with the highest reported short interest</h2>
        <p className="sh-section-sub">
          Where every screen starts. <TextLink href="/top">See the full top 100 most shorted ASX stocks</TextLink>.
        </p>
      </div>
      <div className="sh-table-wrap">
        <table className="sh-table">
          <caption>
            The 20 most shorted ASX stocks by ASIC-reported short interest, four trading days behind.
          </caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Stock</th>
              {classified && (
                <th scope="col" className="is-wide">
                  Industry
                </th>
              )}
              <th scope="col" className="is-num">
                Short %
              </th>
            </tr>
          </thead>
          <tbody>
            {stocks.map((stock, index) => {
              const industry = industryLabel(stock.industry);
              return (
                <tr key={stock.productCode}>
                  <td className="sh-rank sh-num">{index + 1}</td>
                  <th scope="row">
                    <StockCell
                      code={stock.productCode}
                      name={formatCompanyName(stock.name, stock.productCode) || stock.name}
                    />
                  </th>
                  {classified && (
                    <td className="is-wide">
                      {industry ? (
                        <span className="sh-iconcell">
                          <SectorIcon industry={industry} size={20} />
                          {industry}
                        </span>
                      ) : (
                        "–"
                      )}
                    </td>
                  )}
                  <td className="is-num">{fixed(stock.latestShortPosition, 2)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
