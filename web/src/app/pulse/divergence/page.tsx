import { type Metadata } from "next";
import Link from "next/link";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { eyebrow, lede, pageTitle } from "~/@/lib/typography";
import { cn } from "~/@/lib/utils";
import { DivergenceExplorer } from "./divergence-explorer";
import { loadDivergence } from "./load-divergence";

const TITLE = "Short vs. Insider & Substantial-Holder Divergence";
const DESCRIPTION =
  "Live ASX signal feed cross-referencing ASIC daily short positions with substantial-holder notices (Forms 603–605) and Appendix 3Y director trades.";
const PAGE_URL = `${siteConfig.url}/pulse/divergence`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "ASX short interest divergence",
    "ASX substantial holder buying shorted stocks",
    "ASX director buying heavily shorted stocks",
    "short squeeze institutional accumulation ASX",
    "ASIC short positions vs substantial holders",
  ],
  openGraph: {
    title: `${TITLE} | ${siteConfig.name}`,
    description: DESCRIPTION,
    url: PAGE_URL,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: `${TITLE} | ${siteConfig.name}`,
    description: DESCRIPTION,
  },
  alternates: {
    canonical: PAGE_URL,
    languages: {
      "en-AU": PAGE_URL,
      "x-default": PAGE_URL,
    },
  },
};

export const revalidate = 3600;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Market Pulse", url: `${siteConfig.url}/pulse` },
  { name: "Divergence Signals", url: PAGE_URL },
];

export default async function DivergenceSignalsPage() {
  const summary = await loadDivergence();

  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <DatasetStructuredData
        datasetInfo={{
          name: TITLE,
          description: DESCRIPTION,
          url: PAGE_URL,
          dateModified: summary.shortAsOf ?? undefined,
        }}
      />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={PAGE_URL}
        keywords={[
          "ASX short divergence",
          "substantial holder notices",
          "Appendix 3Y director trades",
          "ASIC short positions",
        ]}
        dataSource="ASIC & ASX"
        dataFrequency="daily"
        lastUpdated={summary.shortAsOf ?? undefined}
      />

      <div className="space-y-6">
        <Breadcrumbs
          items={[
            { label: "Market Pulse", href: "/pulse" },
            { label: "Divergence Signals", href: "/pulse/divergence" },
          ]}
        />

        <header className="space-y-2 border-b border-border/60 pb-5">
          <p className={eyebrow}>Short Interest × Register Intelligence</p>
          <h1 className={cn(pageTitle, "leading-[1.1]")}>{TITLE}</h1>
          <p className={cn(lede, "max-w-3xl")}>
            Cross-referencing elevated ASIC short positions against ASX
            substantial-holder filings and Appendix 3Y director trades to
            highlight where institutional capital disagrees with short sellers.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-xs text-muted-foreground">
            <Link href="/pulse" className="text-primary hover:underline">
              ← Market Pulse
            </Link>
            <Link href="/ownership/notices" className="hover:text-foreground hover:underline">
              All substantial notices
            </Link>
            <Link href="/strategies/short-backtest" className="hover:text-foreground hover:underline">
              Short-interest backtester
            </Link>
          </div>
        </header>

        <DivergenceExplorer summary={summary} />

        <DigestSubscribeStrip context="divergence" />
      </div>
    </DashboardLayout>
  );
}
