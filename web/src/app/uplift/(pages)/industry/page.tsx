import "~/styles/uplift/markets.css";
import { getIndustryData } from "~/app/actions/industry/getIndustryData";
import { bailOnEmptyRender } from "~/app/actions/config";
import { industryCollection } from "~/app/industry/collection";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { IndustryGlobePanel } from "~/@/components/uplift/markets/industry-globe-panel";
import { IndustryRanking } from "~/@/components/uplift/markets/industry-ranking";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Callout, Section } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";

/** `/industry` in the uplift: every industry by average short interest. */
export { metadata } from "~/app/industry/page";

// Static ISR matching app/industry/page.tsx.
export const revalidate = 21600;

export default async function IndustriesPage() {
  const industries = await getIndustryData();
  if (industries.length === 0) await bailOnEmptyRender();
  return (
    <main id="content" className="sh-page sh-page--flat sh-markets">
      {industries.length === 0 && <span hidden data-isr-shell="empty" />}
      <JsonLd data={industryCollection(industries)} />
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Industries", url: `${siteConfig.url}/industry` },
        ]}
      />
      <PageHead
        kicker="Industries"
        title="Short interest by industry"
        lead="How much of each ASX industry is sold short, on average, and which stock in it is shorted most. From ASIC’s daily reports, published four trading days later."
        actions={
          <>
            <ButtonLink href="/industry-intelligence" variant="primary" iconRight="arrow-right">
              Industry intelligence
            </ButtonLink>
            <ButtonLink href="/top" icon="list">
              Most shorted stocks
            </ButtonLink>
          </>
        }
      />

      {industries.length > 0 ? (
        <>
          <IndustryGlobePanel />
          <IndustryRanking industries={industries} />
        </>
      ) : (
        <p>The industries did not load. Please try again shortly.</p>
      )}

      <Callout kicker="Industry intelligence" title="Turn any industry table into a cited sector story">
        <p>
          Explore crowding, top stocks and alerts. The ASIC short interest behind it is free, and
          alerts are there when you want to keep watching an industry.
        </p>
        <p className="sh-actions">
          <ButtonLink href="/industry-intelligence" iconRight="arrow-right">
            Open the story
          </ButtonLink>
        </p>
      </Callout>

      <Section id="about-industry-shorts" title="Understanding industry short positions">
        <div className="sh-prose">
          <p>
            Short selling activity varies significantly across different industry sectors on the ASX.
            Understanding which industries are heavily shorted can provide valuable insights into
            market sentiment and potential opportunities.
          </p>
          <h3>High short interest industries</h3>
          <p>
            Sectors like mining (especially lithium and rare earths), speculative technology, and
            retail often see higher short interest due to their volatile nature and sensitivity to
            commodity prices or consumer spending patterns.
          </p>
          <h3>Lower short interest industries</h3>
          <p>
            Defensive sectors such as utilities, healthcare, and essential consumer staples typically
            maintain lower short interest levels due to their stable revenue streams and lower
            volatility.
          </p>
        </div>
      </Section>
    </main>
  );
}
