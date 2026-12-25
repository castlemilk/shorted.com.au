import { notFound } from "next/navigation";
import { generateMetadata as current } from "~/app/insider-trading/[stockCode]/page";
import {
  INSIDER_CODE_PATTERN,
  hasReviewedFilings,
  insiderJsonLd,
  insiderRows,
  readInsiderStock,
  readTrades,
} from "~/app/insider-trading/[stockCode]/trades-data";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { DirectorTrades } from "~/@/components/uplift/people/director-trades";
import { ButtonLink, TextLink } from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { INTEREST_MEASURE_DEFINITIONS, SHORT_DISCLOSURE_BOUNDARY_NOTE } from "~/@/lib/ownership/director-holder-events";
import { withShareImage } from "~/@/lib/uplift/share-image";
import "~/styles/uplift/people.css";

/** `/insider-trading/[stockCode]` in the uplift. The current one is app/insider-trading/[stockCode]/page.tsx. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "ASX Director Trades — Shorted.com.au" });
}

export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}

export default async function StockInsiderTradingPage({ params }: { params: Promise<{ stockCode: string }> }) {
  const code = (await params).stockCode.toUpperCase();
  if (!INSIDER_CODE_PATTERN.test(code)) notFound();
  // Both reads throw when they fail, so a page with no trades is never kept in place of the last good one.
  const [response, stock] = await Promise.all([readTrades(code), readInsiderStock(code)]);
  if (!stock && !hasReviewedFilings(response)) notFound();

  const events = insiderRows(response);
  const companyName = stock?.name?.length ? stock.name : code;
  const companyLabel = companyName === code ? code : `${companyName} (${code})`;
  const { article, itemList } = insiderJsonLd({ code, companyName, companyLabel, response });
  const { director_notifiable_interest: director, relevant_voting_interest: voting } = INTEREST_MEASURE_DEFINITIONS;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData
        items={[
          { label: "Insider Trading", href: "/insider-trading" },
          { label: code, href: `/insider-trading/${code}` },
        ]}
      />
      <JsonLd data={article} />
      <JsonLd data={itemList} />
      <LLMMeta
        title={`${code} Director Trades`}
        description={`Director trades for ${companyName} (ASX:${code}) from Appendix 3Y filings.`}
        keywords={[`${code} insider trading`, `${code} director trades`]}
        dataSource="ASX Appendix 3Y"
        dataFrequency="daily"
        requiresAuth={false}
      />
      <PageHead
        crumbs={[{ label: "Insider trading", href: "/insider-trading" }, { label: code }]}
        kicker="Insiders"
        title={`${companyLabel} director trades`}
        mark={<StockLogo code={code} size={48} />}
        lead="Insider activity from ASX Appendix 3Y filings."
        actions={
          stock && (
            <>
              <ButtonLink href={`/shorts/${code}`}>Back to {code}</ButtonLink>
              <ButtonLink href={`/ownership/stocks/${code}`}>Substantial holders</ButtonLink>
              <ButtonLink href="/pulse/divergence">Divergence signals</ButtonLink>
            </>
          )
        }
      />

      {events.length === 0 ? (
        <p className="sh-people-note" role="status">
          No director trades recorded for {code} yet. Check back as ASX Appendix 3Y filings are ingested daily.
        </p>
      ) : (
        <>
          <DirectorTrades stockCode={code} events={events} showAlertCta={Boolean(stock)} />
          <aside className="sh-card sh-people-notes" aria-label="Statutory disclosure definitions and boundaries">
            <h2 className="sh-people-small">Statutory disclosure boundary &amp; measure definitions</h2>
            <p className="sh-people-note">{SHORT_DISCLOSURE_BOUNDARY_NOTE}</p>
            <p className="sh-people-note">
              <strong>{director.label}:</strong> {director.definition}
            </p>
            <p className="sh-people-note">
              <strong>{voting.label}:</strong> {voting.definition}
            </p>
            <ul className="sh-people-links">
              <li>
                <TextLink href={`/ownership/stocks/${code}`}>
                  Inspect {code} substantial holders (Forms 603/604/605)
                </TextLink>
              </li>
              <li>
                <TextLink href="/ownership/notices">Browse market-wide notice feed</TextLink>
              </li>
            </ul>
          </aside>
        </>
      )}

      <p className="sh-people-note">
        Source: ASX Appendix 3Y filings (Corporations Act s205G). Director trades must be lodged with the ASX within 14
        days of the change in interest. See the official <TextLink href="/methodology">methodology</TextLink>.
      </p>
    </main>
  );
}
