import type { Metadata } from "next";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { siteConfig } from "~/@/config/site";
import { IndustryIntelligenceClient } from "./industry-intelligence-client";
import { loadStories } from "./stories";

export const revalidate = 21600;
// Cold renders fan out to the shorts backend (top-shorts series + per-industry
// evidence); a cold Cloud Run start must not push us past the default function
// budget and 504.
export const maxDuration = 60;

export const metadata: Metadata = {
  title: "Industry Intelligence | Short Interest & Top Stocks",
  description:
    "Explore ASX short-interest crowding by industry, connect sectors to top shorted stocks, and create alert monitors.",
  alternates: {
    canonical: `${siteConfig.url}/industry-intelligence`,
  },
  openGraph: {
    title: "Industry Intelligence",
    description:
      "ASX industry short-interest stories with ranked company links and alert entry points.",
    url: `${siteConfig.url}/industry-intelligence`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
};

export default async function IndustryIntelligencePage() {
  const stories = await loadStories();

  return (
    <DashboardLayout>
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
          {
            name: "Industry Intelligence",
            url: `${siteConfig.url}/industry-intelligence`,
          },
        ]}
      />
      <IndustryIntelligenceClient stories={stories} />
    </DashboardLayout>
  );
}
