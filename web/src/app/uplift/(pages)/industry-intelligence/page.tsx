import "~/styles/uplift/kept-page.css";
import "~/styles/uplift/tools2.css";
import { metadata as current } from "~/app/industry-intelligence/page";
import { loadStories } from "~/app/industry-intelligence/stories";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { IndustryDesk } from "~/@/components/uplift/desks/industry-desk";
import { siteConfig } from "~/@/config/site";
import { withShareImage } from "~/@/lib/uplift/share-image";

/**
 * `/industry-intelligence` in the uplift. The workspace is the current page's, with the uplift's
 * heading: app/industry-intelligence/industry-intelligence-client.tsx.
 */

export const metadata = withShareImage(current, {
  alt: "ASX Industry Intelligence — which sectors are being shorted",
});

// As app/industry-intelligence/page.tsx.
export const revalidate = 21600;
export const maxDuration = 60;

export default async function IndustryIntelligencePage() {
  const stories = await loadStories();
  return (
    <main id="content" className="sh-page sh-page--flat">
      <LLMMeta
        title="Industry Intelligence"
        description="ASX industry short-interest crowding with cited public-source evidence: ATO corporate tax, AusTender contracts, and NGER emissions for exact-matched entities."
        keywords={[
          "ASX short interest by industry",
          "industry short selling",
          "corporate tax transparency ASX",
          "government contracts ASX companies",
        ]}
        url={`${siteConfig.url}/industry-intelligence`}
        dataSource="ASIC short position reports; ATO Corporate Tax Transparency; AusTender; Clean Energy Regulator NGER"
        dataFrequency="daily"
        requiresAuth={false}
      />
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Industry Intelligence", url: `${siteConfig.url}/industry-intelligence` },
        ]}
      />
      <IndustryDesk stories={stories} />
    </main>
  );
}
