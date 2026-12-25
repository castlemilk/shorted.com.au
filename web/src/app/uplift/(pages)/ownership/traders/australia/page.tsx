import { getInvestorDiscovery } from "~/app/actions/australianInvestors";
import { bailOnEmptyRender } from "~/app/actions/config";
import { siteConfig } from "~/@/config/site";
import { AustralianInvestorDirectory } from "~/@/components/ownership/traders/australian-investor-directory";
import { MarqueeInvestorSpotlight } from "~/@/components/ownership/traders/marquee-investor-spotlight";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ShellMark } from "~/@/components/uplift/people/shell-mark";
import { AUSTRALIAN_INVESTORS_PATH } from "~/@/lib/ownership/australian-investors";
import { TRADERS_PATH } from "~/@/lib/ownership/traders";
import { formatIsoDate } from "~/@/lib/strategies/format";

/** `/ownership/traders/australia` in the uplift. The current one is app/ownership/traders/australia/page.tsx. */
export { metadata } from "~/app/ownership/traders/australia/page";

// As app/ownership/traders/australia/page.tsx.
export const revalidate = 21600;

const PAGE_URL = `${siteConfig.url}${AUSTRALIAN_INVESTORS_PATH}`;

export default async function AustralianInvestorsPage() {
  const feed = await getInvestorDiscovery();
  const complete = feed.status === "complete";
  if (!complete) await bailOnEmptyRender();
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData
        items={[
          { label: "Ownership", href: "/ownership" },
          { label: "Traders", href: TRADERS_PATH },
          { label: "Australian investors", href: AUSTRALIAN_INVESTORS_PATH },
        ]}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: "Australian investor tracker",
          description:
            "Directory of shareholders named in ASX substantial holding notices and company annual reports.",
          url: PAGE_URL,
        }}
      />
      <LLMMeta
        title="Australian investor tracker"
        description="Shareholders named in ASX notices and company annual top-20 registers."
        keywords={["Australian investors", "ASX substantial holders", "ASX top 20 shareholders"]}
        url={PAGE_URL}
        dataSource="ASX Announcements"
        dataFrequency="daily"
        lastUpdated={feed.asOf || undefined}
      />
      <PageHead
        crumbs={[
          { label: "Ownership", href: "/ownership" },
          { label: "Traders", href: TRADERS_PATH },
          { label: "Australian investors" },
        ]}
        kicker="Ownership"
        title="Australian investor tracker"
        lead="Shareholders named in ASX notices and company annual reports."
      />
      {feed.asOf && (
        <p className="sh-people-note">
          Filings through <time dateTime={feed.asOf}>{formatIsoDate(feed.asOf)}</time>
        </p>
      )}
      <ShellMark when={!complete} />
      <div className="sh-kept sh-people-stack">
        <MarqueeInvestorSpotlight />
        <AustralianInvestorDirectory feed={feed} />
      </div>
    </main>
  );
}
