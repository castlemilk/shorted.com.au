import { Suspense } from "react";
import "~/styles/uplift/reading.css";
import { screenStocks } from "~/app/actions/screenStocks";
import { metadata as current } from "~/app/directory/page";
import { ScreenerSortField, SortDirection } from "~/gen/shorts/v1alpha1/screener_pb";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { fixed } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { StockCell } from "~/@/components/uplift/page/stock-cell";
import { ButtonLink, Callout, Section, TextLink } from "~/@/components/uplift/primitives";
import { Letters } from "~/@/components/uplift/reading/letters";
import { siteConfig } from "~/@/config/site";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { formatMarketCap } from "~/app/screener/screener-filters";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/directory` in the uplift. The current one is app/directory/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Company Directory" });

// As app/directory/page.tsx.
export const revalidate = 3600;

const LISTED = 48;

export default function DirectoryPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Directory", url: `${siteConfig.url}/directory` },
        ]}
      />
      <PageHead
        kicker="Directory"
        title="ASX stock directory"
        lead="Browse all Australian listed companies with short position data"
        actions={
          <ButtonLink href="/screener" icon="filter">
            Full screener
          </ButtonLink>
        }
      />
      <Section id="letters" title="Browse by letter">
        <Letters />
      </Section>
      {/* Streamed: a slow list never holds up the letters. */}
      <Suspense fallback={<div className="sh-card sh-map-wait" aria-busy />}>
        <Largest />
      </Suspense>
      <Callout kicker="Most shorted" title="Looking for most shorted stocks?">
        <p>See which ASX stocks have the highest short interest right now.</p>
        <p className="sh-actions">
          <ButtonLink href="/top" variant="primary" iconRight="arrow-right">
            View top shorted stocks
          </ButtonLink>
        </p>
      </Callout>
      <p className="sh-rd-note">
        Looking for a code? <TextLink href="/search">Search every stock</TextLink>.
      </p>
    </main>
  );
}

/** The companies the current page lists: the largest by market value. */
async function Largest() {
  const answer = await screenStocks(
    undefined,
    ScreenerSortField.MARKET_CAP,
    SortDirection.DESC,
    LISTED,
    0,
  ).catch(() => null);
  const stocks = answer?.stocks ?? [];
  if (stocks.length === 0) return null;
  return (
    <Section
      id="largest"
      title="Browse ASX companies"
      sub="The largest listed companies by market cap, with current short interest from ASIC data."
    >
      <div className="sh-table-wrap">
        <table className="sh-table">
          <thead>
            <tr>
              <th scope="col">Company</th>
              <th scope="col" className="is-wide">
                Industry
              </th>
              <th scope="col" className="is-num">
                Market cap
              </th>
              <th scope="col" className="is-num">
                Short
              </th>
            </tr>
          </thead>
          <tbody>
            {stocks.map((stock) => (
              <tr key={stock.stockCode}>
                <th scope="row">
                  <StockCell code={stock.stockCode} name={stock.companyName || stock.stockCode} />
                </th>
                <td className="is-wide">{industryLabel(stock.industry) || "–"}</td>
                <td className="is-num">
                  {stock.marketCap > 0 ? `$${formatMarketCap(stock.marketCap)}` : "–"}
                </td>
                <td className="is-num">{stock.shortPct > 0 ? `${fixed(stock.shortPct, 2)}%` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
