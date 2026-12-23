import { metadata as current } from "~/app/ownership/traders/page";
import { siteConfig } from "~/@/config/site";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { TraderDirectory } from "~/@/components/uplift/people/trader-directory";
import { ButtonLink } from "~/@/components/uplift/primitives";
import { AUSTRALIAN_INVESTORS_PATH } from "~/@/lib/ownership/australian-investors";
import { TRADERS_PATH } from "~/@/lib/ownership/traders";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/ownership/traders` in the uplift. The current one is app/ownership/traders/page.tsx. */

export const metadata = withShareImage(current, { alt: "Trader profiles and Australian investor tracker" });

// As app/ownership/traders/page.tsx.
export const revalidate = 21600;

const PAGE_URL = `${siteConfig.url}${TRADERS_PATH}`;

export default function TradersPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData
        items={[
          { label: "Ownership", href: "/ownership" },
          { label: "Traders", href: TRADERS_PATH },
        ]}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: "Trader profiles and disclosed holdings",
          description: "Directory of investment managers, ASX directors and named Australian shareholders.",
          url: PAGE_URL,
        }}
      />
      <LLMMeta
        title="Trader profiles and disclosed holdings"
        description="Directory of investment managers, ASX directors and people named in Australian shareholder registers."
        keywords={["ASX trader profiles", "Australian investors", "substantial shareholders"]}
        url={PAGE_URL}
        dataSource="ASX Announcements & SEC 13F"
        dataFrequency="daily"
      />
      <PageHead
        crumbs={[{ label: "Ownership", href: "/ownership" }, { label: "Traders" }]}
        kicker="Ownership"
        title="Trader profiles"
        lead="Follow an investment manager through their firm’s holdings, or find a director’s disclosed transactions in an ASX company."
      />
      <section className="sh-card sh-people-offer" aria-labelledby="tracker">
        <div>
          <h2 id="tracker">Australian investor tracker</h2>
          <p className="sh-people-note">
            Find named holders in ASX filings and annual top-20 registers. Save the people you follow.
          </p>
        </div>
        <ButtonLink href={AUSTRALIAN_INVESTORS_PATH} iconRight="arrow-right">
          Open the tracker
        </ButtonLink>
      </section>
      <TraderDirectory />
    </main>
  );
}
