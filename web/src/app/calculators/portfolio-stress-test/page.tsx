import { Suspense } from "react";
import { type Metadata } from "next";
import Link from "next/link";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { JsonLd } from "~/@/components/seo/json-ld";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { eyebrow, pageTitle } from "~/@/lib/typography";
import { cn } from "~/@/lib/utils";
import { CalculatorsClient } from "../calculators-client";
import { loadCalculatorData } from "../calculator-data";

const PAGE_URL = `${siteConfig.url}/calculators/portfolio-stress-test`;
const TITLE = "ASX Portfolio Short-Exposure Stress-Tester";
const DESCRIPTION =
  "Check how heavily shorted your ASX portfolio is. Measure weighted short interest, crowding tiers, and days-to-cover risk across your holdings using official ASIC data.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "ASX portfolio short exposure",
    "portfolio short interest stress test",
    "check shorted stocks in my ASX portfolio",
    "ASIC short interest risk calculator",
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
    languages: { "en-AU": PAGE_URL, "x-default": PAGE_URL },
  },
};

export const revalidate = 86400;

const FAQS = [
  {
    q: "How does the Portfolio Short-Exposure Stress-Tester work?",
    a: "Enter your ASX holdings and weights (or share a link) to compute your portfolio's dollar-weighted short interest, flag high-crowding positions, and export a CSV/Markdown risk summary.",
  },
  {
    q: "Can I get notified if a holding's short interest jumps?",
    a: "Yes. Click Alert next to any holding to open a pre-filled short-interest monitor on Shorted.",
  },
];

export default async function PortfolioStressTestPage() {
  const data = await loadCalculatorData();

  const breadcrumbs = [
    { name: "Home", url: siteConfig.url },
    { name: "Calculators", url: `${siteConfig.url}/calculators` },
    { name: "Portfolio Stress-Tester", url: PAGE_URL },
  ];

  const webAppSchema = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: TITLE,
    url: PAGE_URL,
    applicationCategory: "FinanceApplication",
    operatingSystem: "Any",
    description: DESCRIPTION,
    offers: { "@type": "Offer", price: "0", priceCurrency: "AUD" },
  };

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <JsonLd data={webAppSchema} />
      <JsonLd data={faqSchema} />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={PAGE_URL}
        keywords={["ASX portfolio short exposure", "portfolio stress test"]}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={data.portfolioAsOf ?? undefined}
      />
      <div className="space-y-8">
        <Breadcrumbs
          items={[
            { label: "Calculators", href: "/calculators" },
            { label: "Portfolio Stress-Tester", href: "/calculators/portfolio-stress-test" },
          ]}
        />
        <section className="border-b border-border/40 pb-6 space-y-2">
          <p className={cn(eyebrow, "font-medium")}>Portfolio Risk Diagnostics</p>
          <h1 className={pageTitle}>{TITLE}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground leading-relaxed">
            Audit your ASX holdings against official ASIC short positions. Spot
            crowded bearish positioning, measure portfolio-weighted short
            exposure, and set alerts on vulnerable tickers.
          </p>
          <div className="flex flex-wrap gap-3 pt-1 text-xs text-muted-foreground">
            <Link href="/calculators/short-squeeze" className="text-primary hover:underline">
              Short Squeeze Simulator →
            </Link>
            <Link href="/calculators/reverse-dcf" className="hover:text-foreground hover:underline">
              Reverse-DCF Calculator
            </Link>
            <Link href="/calculators/dislocation-matrix" className="hover:text-foreground hover:underline">
              Dislocation Matrix
            </Link>
          </div>
        </section>

        <Suspense fallback={<div className="h-64 rounded-lg border bg-muted/30 animate-pulse" />}>
          <CalculatorsClient {...data} defaultTab="portfolio" />
        </Suspense>

        <section className="rounded-lg border border-border bg-card p-5 space-y-3">
          <h2 className="text-base font-semibold">Portfolio stress-test FAQ</h2>
          <dl className="space-y-3 text-sm">
            {FAQS.map((f) => (
              <div key={f.q}>
                <dt className="font-medium">{f.q}</dt>
                <dd className="text-xs text-muted-foreground mt-1 leading-relaxed">{f.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <DigestSubscribeStrip context="calculators" />
      </div>
    </DashboardLayout>
  );
}
