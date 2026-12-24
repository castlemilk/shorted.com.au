import { type Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PulseContent } from "./pulse-content";
import { loadPulse } from "./load-pulse";

export const metadata: Metadata = {
  title: "Market Pulse — Unusual ASX Short Flow & Crowded Trades",
  description:
    "Track daily ASX short-interest movers, crowded squeeze watchlists, sector short concentration, and observed market moves from official ASIC data (T+4).",
  keywords: [
    "ASX market pulse",
    "unusual short interest ASX",
    "ASX short covering",
    "crowded short trades Australia",
    "ASIC short flow movers",
  ],
  openGraph: {
    title: "Market Pulse — Unusual ASX Short Flow | Shorted",
    description:
      "Daily overview of ASX short-interest builders, short covering, crowded trades, and sector concentration from official ASIC data.",
    url: `${siteConfig.url}/pulse`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "Market Pulse — Unusual ASX Short Flow | Shorted",
    description:
      "Daily overview of ASX short-interest builders, short covering, crowded trades, and sector concentration from official ASIC data.",
  },
  alternates: {
    canonical: `${siteConfig.url}/pulse`,
    languages: {
      "en-AU": `${siteConfig.url}/pulse`,
      "x-default": `${siteConfig.url}/pulse`,
    },
    types: {
      "application/rss+xml": `${siteConfig.url}/pulse/rss.xml`,
    },
  },
};

export const revalidate = 1800;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Market Pulse", url: `${siteConfig.url}/pulse` },
];

export default async function PulsePage() {
  const { topData, battlegrounds, industries, marketMoves } = await loadPulse();

  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <DatasetStructuredData
        datasetInfo={{
          name: "ASX Market Pulse — Unusual Short Flow & Crowded Trades",
          description:
            "Daily snapshot of ASX short-interest builders, short covering, crowded squeeze trades, and sector concentration from official ASIC data.",
          url: `${siteConfig.url}/pulse`,
          dateModified: topData?.lastUpdated,
        }}
      />
      <LLMMeta
        title="ASX Market Pulse — Unusual Short Interest & Crowded Trades"
        description="Daily snapshot of ASX short-interest builders, short covering, crowded squeeze trades, and sector concentration from official ASIC data."
        url={`${siteConfig.url}/pulse`}
        keywords={[
          "ASX market pulse",
          "short covering ASX",
          "crowded short trades",
        ]}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={topData?.lastUpdated}
      />
      <div className="space-y-6">
        <Breadcrumbs items={[{ label: "Market Pulse", href: "/pulse" }]} />
        <PulseContent
          topData={topData}
          battlegrounds={battlegrounds}
          industries={industries}
          marketMoves={marketMoves}
        />
      </div>
    </DashboardLayout>
  );
}
