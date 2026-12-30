import { Suspense } from "react";
import "~/styles/uplift/tools2.css";
import { loadDirectory } from "~/app/stocks/directory";
import { POPULAR_STOCKS } from "~/app/stocks/popular-stocks";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Section } from "~/@/components/uplift/primitives";
import { DirectoryTable } from "~/@/components/uplift/stocks/directory-table";
import { StockSearch, StockSearchWait } from "~/@/components/uplift/stocks/stock-search";

/** `/stocks` in the uplift: find a company. The current one is app/stocks/page.tsx. */
export { metadata } from "~/app/stocks/page";

// As app/stocks/page.tsx.
export const revalidate = 21600;

export default function StocksPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        kicker="Stocks"
        title="ASX company directory"
        lead="Search 2,200+ ASX-listed companies and open any stock’s short selling position, historical trend and market data, sourced from official ASIC short position reports."
        actions={
          <ButtonLink href="/directory" icon="list">
            A to Z
          </ButtonLink>
        }
      />
      <Suspense fallback={<StockSearchWait popular={POPULAR_STOCKS} />}>
        <StockSearch popular={POPULAR_STOCKS} />
      </Suspense>
      <Suspense fallback={<div className="sh-t2-wait" aria-busy />}>
        <Directory />
      </Suspense>
    </main>
  );
}

/** Left out when the API is unavailable. The search still works. */
async function Directory() {
  const stocks = await loadDirectory();
  if (!stocks.length) return null;
  return (
    <Section
      id="company-directory-heading"
      title="Browse ASX companies"
      sub="The largest listed companies by market cap, with current short interest from ASIC data."
      action={{ href: "/screener", label: "Full screener" }}
    >
      <DirectoryTable stocks={stocks} />
    </Section>
  );
}
