import { type Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { getIndustryData } from "~/app/actions/industry/getIndustryData";
import { getMarketMovesFeed } from "~/app/actions/market-moves/getMarketMoves";
import { bailOnEmptyRender } from "~/app/actions/config";
import { PulseContent, type PulseBattlegroundItem } from "./pulse-content";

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

export const revalidate = 300;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Market Pulse", url: `${siteConfig.url}/pulse` },
];

export default async function PulsePage() {
  const [topData, battlegroundsResp, industries, marketMoves] =
    await Promise.all([
      getTopPageData("3m", 100).catch(() => null),
      getBattlegrounds(BattlegroundView.SQUEEZE, 8, 0).catch(() => null),
      getIndustryData().catch(() => []),
      getMarketMovesFeed().catch(() => []),
    ]);

  const battlegrounds: PulseBattlegroundItem[] = (
    battlegroundsResp ? toBattlegroundRows(battlegroundsResp.stocks) : []
  ).map((row) => ({
    code: row.stockCode,
    name: row.companyName || row.stockCode,
    shortPct: row.shortPct,
    shortPctChange4w: row.shortPctChange4w,
    daysToCover: row.daysToCover,
  }));

  if (!topData && battlegrounds.length === 0 && industries.length === 0) {
    await bailOnEmptyRender();
  }

  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <DatasetStructuredData
        datasetInfo={{
          name: "ASX Market Pulse — Unusual Short Flow & Crowded Trades",
          description:
            "Daily snapshot of ASX short-interest builders, short covering, crowded squeeze trades, and sector concentration from official ASIC data.",
          dateModified: topData?.lastUpdated,
          keywords: ["ASX market pulse", "short covering ASX", "crowded short trades"],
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
          marketMoves={marketMoves ?? []}
        />
      </div>
    </DashboardLayout>
  );
}
