import { type Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { JsonLd } from "~/@/components/seo/json-ld";
import { eyebrow, lede, pageTitle } from "~/@/lib/typography";
import { cn } from "~/@/lib/utils";
import { ShortBacktestSandbox } from "./short-backtest-sandbox";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";

const TITLE = "ASX Short-Interest Strategy Backtester";
const DESCRIPTION =
  "Backtest custom ASIC short-interest rules on any ASX stock: test crowded-short thresholds, 20-day short surges, and short-covering triggers with T+4 lag and transaction costs.";
const PAGE_URL = `${siteConfig.url}/strategies/short-backtest`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "ASX short interest backtest",
    "short squeeze strategy backtester",
    "ASIC short position backtest",
    "ASX trading strategy sandbox",
    "short covering backtest Australia",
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

export const revalidate = 21600;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Strategies", url: `${siteConfig.url}/strategies` },
  { name: "Short-Interest Backtester", url: PAGE_URL },
];

export default function ShortBacktestPage() {
  const webAppSchema = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: TITLE,
    url: PAGE_URL,
    applicationCategory: "FinanceApplication",
    operatingSystem: "Any",
    description: DESCRIPTION,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "AUD",
    },
  };

  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <JsonLd data={webAppSchema} />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={PAGE_URL}
        keywords={[
          "ASX short interest backtester",
          "T+4 ASIC lag backtest",
          "short covering strategy",
        ]}
        dataSource="ASIC & ASX"
        dataFrequency="daily"
      />

      <div className="min-w-0 space-y-6" data-public-document="short-backtest-v1">
        <Breadcrumbs
          items={[
            { label: "Strategies", href: "/strategies" },
            {
              label: "Short-Interest Backtester",
              href: "/strategies/short-backtest",
            },
          ]}
        />

        <header className="space-y-2 border-b border-border/60 pb-5">
          <p className={eyebrow}>Interactive Strategy Sandbox · T+4 Lag Enforced</p>
          <h1 className={cn(pageTitle, "leading-[1.1]")}>{TITLE}</h1>
          <p className={cn(lede, "max-w-3xl")}>
            Test your own short-interest hypothesis on any ASX stock against
            official ASIC daily short reports and historical daily closes, with
            explicit T+4 publication lag and round-trip transaction costs.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-xs text-muted-foreground">
            <Link href="/strategies" className="text-primary hover:underline">
              ← All 5 canonical strategies
            </Link>
            <Link
              href="/strategies/crowded-short-breakout/backtest"
              className="hover:text-foreground hover:underline"
            >
              Crowded-Short Breakout (universe backtest)
            </Link>
            <Link
              href="/pulse/divergence"
              className="hover:text-foreground hover:underline"
            >
              Divergence signal feed
            </Link>
          </div>
        </header>

        <Suspense
          fallback={
            <div
              role="status"
              aria-busy="true"
              className="min-h-screen animate-pulse rounded-md border border-border/60 bg-card"
            />
          }
        >
          <ShortBacktestSandbox />
        </Suspense>

        <DigestSubscribeStrip context="backtest" />
      </div>
    </DashboardLayout>
  );
}
