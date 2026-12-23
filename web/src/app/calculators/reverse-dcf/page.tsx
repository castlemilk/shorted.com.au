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

const PAGE_URL = `${siteConfig.url}/calculators/reverse-dcf`;
const TITLE = "ASX Reverse-DCF Valuation Calculator";
const DESCRIPTION =
  "Solve the 10-year free-cash-flow growth rate implied by an ASX stock's current market cap and net debt, anchored to the live RBA cash rate.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "ASX reverse DCF calculator",
    "implied growth rate calculator Australia",
    "Australian stock DCF calculator",
    "RBA cash rate WACC valuation",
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
    q: "What does a Reverse-DCF tell you about a shorted ASX stock?",
    a: "Instead of guessing future growth, a Reverse-DCF works backward from today's enterprise value to reveal the exact 10-year annual free-cash-flow growth rate the market is already pricing in.",
  },
  {
    q: "How is the default discount rate anchored in Australia?",
    a: "The default WACC starts from the live RBA cash rate plus an Australian equity risk premium, and can be adjusted in real time to stress-test sensitivity to rate changes.",
  },
];

export default async function ReverseDcfCalculatorPage() {
  const data = await loadCalculatorData();

  const breadcrumbs = [
    { name: "Home", url: siteConfig.url },
    { name: "Calculators", url: `${siteConfig.url}/calculators` },
    { name: "Reverse-DCF Calculator", url: PAGE_URL },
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
        keywords={["ASX reverse DCF calculator", "implied growth valuation"]}
        dataSource="RBA & ASIC"
        dataFrequency="daily"
      />
      <div className="space-y-8">
        <Breadcrumbs
          items={[
            { label: "Calculators", href: "/calculators" },
            { label: "Reverse-DCF Calculator", href: "/calculators/reverse-dcf" },
          ]}
        />
        <section className="border-b border-border/40 pb-6 space-y-2">
          <p className={cn(eyebrow, "font-medium")}>
            Valuation Modelling · RBA Cash Rate {data.rbaRatePct.toFixed(2)}%
          </p>
          <h1 className={pageTitle}>{TITLE}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground leading-relaxed">
            Solve the 10-year cash-flow growth rate embedded in an ASX
            company&apos;s share price, anchored to the current RBA cash rate (
            {data.rbaRatePct.toFixed(2)}%
            {data.rbaAsOf ? ` as of ${data.rbaAsOf}` : ""}).
          </p>
          <div className="flex flex-wrap gap-3 pt-1 text-xs text-muted-foreground">
            <Link href="/calculators/short-squeeze" className="text-primary hover:underline">
              Short Squeeze Simulator →
            </Link>
            <Link href="/calculators/portfolio-stress-test" className="hover:text-foreground hover:underline">
              Portfolio Stress-Tester
            </Link>
            <Link href="/calculators/dislocation-matrix" className="hover:text-foreground hover:underline">
              Dislocation Matrix
            </Link>
          </div>
        </section>

        <Suspense fallback={<div className="h-64 rounded-lg border bg-muted/30 animate-pulse" />}>
          <CalculatorsClient {...data} defaultTab="dcf" />
        </Suspense>

        <section className="rounded-lg border border-border bg-card p-5 space-y-3">
          <h2 className="text-base font-semibold">Reverse-DCF FAQ</h2>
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
