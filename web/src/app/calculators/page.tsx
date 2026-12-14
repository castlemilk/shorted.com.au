import { Suspense } from "react";
import { type Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { JsonLd } from "~/@/components/seo/json-ld";
import { getLatestRbaCashRate } from "~/app/actions/getLatestRbaCashRate";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { DEFAULT_RBA_CASH_RATE_PCT } from "~/@/lib/valuation/reverse-dcf";
import { type PortfolioStockReference } from "~/@/lib/valuation/portfolio-stress";
import { type DislocationInputStock } from "~/@/lib/valuation/dislocation";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { pageTitle, eyebrow } from "~/@/lib/typography";
import { cn } from "~/@/lib/utils";
import { CalculatorsClient } from "./calculators-client";

export const metadata: Metadata = {
  title: "ASX Short Squeeze, Reverse-DCF, Portfolio Stress & Dislocation Calculators",
  description:
    "Free interactive ASX investing calculators: Days-to-Cover Short Squeeze Simulator, 10-year Reverse-DCF anchored to the RBA cash rate, Portfolio Short-Exposure Stress-Tester, and Sector Dislocation Matrix.",
  keywords: [
    "ASX short squeeze calculator",
    "days to cover calculator",
    "ASX reverse DCF calculator",
    "ASX portfolio short exposure stress test",
    "ASX sector short dislocation matrix",
    "Australian stock valuation calculator",
    "short interest cover days",
  ],
  openGraph: {
    title: "ASX Short Squeeze, Reverse-DCF & Portfolio Calculators | Shorted",
    description:
      "Interactive ASX modelling tools: Days-to-Cover Short Squeeze Simulator, Reverse-DCF Calculator, Portfolio Stress-Tester, and Sector Dislocation Matrix.",
    url: `${siteConfig.url}/calculators`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "ASX Short Squeeze, Reverse-DCF & Portfolio Calculators | Shorted",
    description:
      "Interactive ASX modelling tools anchored to official ASIC short interest and the RBA cash rate.",
  },
  alternates: {
    canonical: `${siteConfig.url}/calculators`,
    languages: {
      "en-AU": `${siteConfig.url}/calculators`,
      "x-default": `${siteConfig.url}/calculators`,
    },
  },
};

export const revalidate = 3600;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Calculators", url: `${siteConfig.url}/calculators` },
];

export default async function CalculatorsPage() {
  const [rba, topData, squeezeResp, divergenceResp] = await Promise.all([
    getLatestRbaCashRate().catch(() => null),
    getTopPageData("3m", 100).catch(() => null),
    getBattlegrounds(BattlegroundView.SQUEEZE, 50, 0).catch(() => null),
    getBattlegrounds(BattlegroundView.DIVERGENCE, 50, 0).catch(() => null),
  ]);
  const rbaRatePct = rba?.ratePct ?? DEFAULT_RBA_CASH_RATE_PCT;
  const rbaAsOf = rba?.asOf ?? null;

  const squeezeRows = squeezeResp ? toBattlegroundRows(squeezeResp.stocks) : [];
  const divergenceRows = divergenceResp
    ? toBattlegroundRows(divergenceResp.stocks)
    : [];

  const refMap = new Map<string, PortfolioStockReference>();
  for (const s of topData?.timeSeries ?? []) {
    const code = s.productCode.toUpperCase();
    refMap.set(code, {
      code,
      name: s.name || code,
      shortPct: s.latestShortPosition,
    });
  }
  for (const row of [...squeezeRows, ...divergenceRows]) {
    const code = row.stockCode.toUpperCase();
    const prev = refMap.get(code);
    refMap.set(code, {
      code,
      name: row.companyName.length > 0 ? row.companyName : (prev?.name ?? code),
      shortPct: row.shortPct > 0 ? row.shortPct : (prev?.shortPct ?? 0),
      shortPctChange4w: row.shortPctChange4w,
      daysToCover: row.daysToCover > 0 ? row.daysToCover : null,
    });
  }
  const portfolioReferences = Array.from(refMap.values());
  const portfolioAsOf = topData?.lastUpdated?.slice(0, 10) ?? null;

  const dislocationStocks: DislocationInputStock[] = [
    ...squeezeRows,
    ...divergenceRows,
  ].map((row) => ({
    stockCode: row.stockCode,
    companyName: row.companyName || row.stockCode,
    industry: row.industry,
    shortPct: row.shortPct,
    shortPctChange4w: row.shortPctChange4w,
    latestPrice: row.latestPrice,
    priceChange1m: row.priceChange1m,
    daysToCover: row.daysToCover,
    squeezeScore: row.squeezeScore,
    divergenceScore: row.divergenceScore,
    marketCap: row.marketCap,
  }));

  const webAppSchema = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "Shorted ASX Short Squeeze, Reverse-DCF, Portfolio Stress & Dislocation Calculators",
    url: `${siteConfig.url}/calculators`,
    applicationCategory: "FinanceApplication",
    operatingSystem: "Any",
    description:
      "Interactive Australian stock market modelling suite: Short Squeeze Days-to-Cover Simulator, 10-year Reverse-DCF Scenario Modeller, Portfolio Short-Exposure Stress-Tester, and Sector Dislocation Matrix.",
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
        title="ASX Short Squeeze & Reverse-DCF Calculators"
        description="Interactive days-to-cover squeeze simulator and 10-year Reverse-DCF calculator for Australian Securities Exchange equities."
        keywords={[
          "ASX short squeeze calculator",
          "days to cover calculator",
          "ASX reverse DCF calculator",
        ]}
        dataSource="ASIC & RBA"
        dataFrequency="daily"
      />

      <div className="space-y-8">
        <Breadcrumbs items={[{ label: "Calculators", href: "/calculators" }]} />

        <section className="border-b border-border/40 pb-6">
          <p className={cn(eyebrow, "mb-2 font-medium")}>Financial Modelling</p>
          <h1 className={pageTitle}>
            ASX Short Squeeze &amp; Valuation Calculators
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground leading-relaxed">
            Run quick institutional-style stress tests on any ASX stock. Model
            realistic short-covering unwind days under volume-participation
            limits, or solve the cash-flow growth rate implied by a company&apos;s
            current valuation using the RBA cash rate ({rbaRatePct.toFixed(2)}%
            {rbaAsOf ? ` as of ${rbaAsOf}` : ""}).
          </p>
        </section>

        <Suspense
          fallback={
            <div className="h-64 rounded-lg border bg-muted/30 animate-pulse" />
          }
        >
          <CalculatorsClient
            rbaRatePct={rbaRatePct}
            rbaAsOf={rbaAsOf}
            portfolioReferences={portfolioReferences}
            portfolioAsOf={portfolioAsOf}
            dislocationStocks={dislocationStocks}
          />
        </Suspense>

        <DigestSubscribeStrip context="calculators" />
      </div>
    </DashboardLayout>
  );
}
