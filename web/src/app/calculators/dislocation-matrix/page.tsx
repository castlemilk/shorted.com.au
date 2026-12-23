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
import { CALCULATOR_PAGES } from "../calculator-pages";

const {
  url: PAGE_URL,
  title: TITLE,
  description: DESCRIPTION,
  faqs: FAQS,
} = CALCULATOR_PAGES["dislocation-matrix"];

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "ASX short dislocation matrix",
    "short interest vs price divergence ASX",
    "ASX bear trap scanner",
    "crowded short breakdown ASX",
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

export default async function DislocationMatrixPage() {
  const data = await loadCalculatorData();

  const breadcrumbs = [
    { name: "Home", url: siteConfig.url },
    { name: "Calculators", url: `${siteConfig.url}/calculators` },
    { name: "Dislocation Matrix", url: PAGE_URL },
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
        keywords={["ASX short dislocation matrix", "short vs price divergence"]}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={data.portfolioAsOf ?? undefined}
      />
      <div className="space-y-8">
        <Breadcrumbs
          items={[
            { label: "Calculators", href: "/calculators" },
            { label: "Dislocation Matrix", href: "/calculators/dislocation-matrix" },
          ]}
        />
        <section className="border-b border-border/40 pb-6 space-y-2">
          <p className={cn(eyebrow, "font-medium")}>Cross-Sectional Positioning</p>
          <h1 className={pageTitle}>{TITLE}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground leading-relaxed">
            Compare 4-week ASIC short-interest changes against 1-month share
            price returns to separate crowded squeeze setups from deteriorating
            breakdowns.
          </p>
          <div className="flex flex-wrap gap-3 pt-1 text-xs text-muted-foreground">
            <Link href="/pulse/divergence" className="text-primary hover:underline">
              Register Divergence Feed →
            </Link>
            <Link href="/calculators/short-squeeze" className="hover:text-foreground hover:underline">
              Short Squeeze Simulator
            </Link>
            <Link href="/calculators/reverse-dcf" className="hover:text-foreground hover:underline">
              Reverse-DCF Calculator
            </Link>
            <Link href="/calculators/portfolio-stress-test" className="hover:text-foreground hover:underline">
              Portfolio Stress-Tester
            </Link>
          </div>
        </section>

        <Suspense fallback={<div className="h-64 rounded-lg border bg-muted/30 animate-pulse" />}>
          <CalculatorsClient {...data} defaultTab="dislocation" />
        </Suspense>

        <section className="rounded-lg border border-border bg-card p-5 space-y-3">
          <h2 className="text-base font-semibold">Dislocation matrix FAQ</h2>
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
