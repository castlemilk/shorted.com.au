import Link from "next/link";
import { insiderHubJsonLd, insiderHubStocks } from "~/app/insider-trading/hub-data";
import { metadata as current } from "~/app/insider-trading/page";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { PageTiles, type PageTile } from "~/@/components/uplift/people/bits";
import { Section } from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { SHORT_DISCLOSURE_BOUNDARY_NOTE } from "~/@/lib/ownership/director-holder-events";
import { withShareImage } from "~/@/lib/uplift/share-image";
import "~/styles/uplift/people.css";

/** `/insider-trading` in the uplift. The current one is app/insider-trading/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Director Trades" });

// As app/insider-trading/page.tsx.
export const revalidate = 21600;

const RELATED: readonly PageTile[] = [
  {
    href: "/ownership/notices",
    title: "Substantial holder notices",
    body: "Filter Forms 603, 604 & 605 (s671B voting power disclosures)",
    icon: "docs",
  },
  {
    href: "/ownership/traders",
    title: "Trader & director profiles",
    body: "Inspect cross-company holdings and reviewed filings",
    icon: "user",
  },
  {
    href: "/alerts?condition=director-trade&utm_source=insider_hub",
    title: "Director & holder alerts",
    body: "Get notified on new Appendix 3Y or s671B filings for watched stocks",
    icon: "alert",
  },
];

export default async function InsiderTradingHubPage() {
  const stocks = await insiderHubStocks();
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData items={[{ label: "Insider Trading", href: "/insider-trading" }]} />
      <JsonLd data={insiderHubJsonLd(stocks)} />
      <LLMMeta
        title="ASX Insider Trading & Director Trades Hub"
        description="Index of ASX stocks with director trades sourced from Appendix 3Y filings, including buy/sell/exercise activity."
        keywords={["ASX insider trading", "director trades", "Appendix 3Y"]}
        dataSource="ASX Appendix 3Y filings"
        dataFrequency="daily"
        requiresAuth={false}
      />
      <PageHead
        kicker="Insiders"
        title="ASX insider trading & director trades"
        lead="Pick a stock to view its director-trade history sourced from ASX Appendix 3Y filings. Coverage focuses on the most-shorted ASX stocks where insider activity matters most."
      />

      <Section id="stocks" title="Stocks">
        {stocks.length === 0 ? (
          <p className="sh-people-note" role="status">
            Unable to load stock list right now — please try again shortly.
          </p>
        ) : (
          <ul className="sh-people-stocks">
            {stocks.map(({ productCode, name }) => (
              <li key={productCode}>
                <Link href={`/insider-trading/${productCode}`} prefetch={false} className="sh-stockcell">
                  <StockLogo code={productCode} size={32} />
                  <span className="sh-stockcell-text">
                    <b>{productCode}</b>
                    <span>{name || productCode}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="related" title="Related disclosures">
        <PageTiles label="Related disclosures" tiles={RELATED} />
        <p className="sh-people-note">{SHORT_DISCLOSURE_BOUNDARY_NOTE}</p>
      </Section>
    </main>
  );
}
