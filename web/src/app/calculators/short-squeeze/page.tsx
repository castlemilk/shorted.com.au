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

const PAGE_URL = `${siteConfig.url}/calculators/short-squeeze`;
const TITLE = "ASX Short Squeeze & Days-to-Cover Calculator";
const DESCRIPTION =
  "Model how many trading sessions short sellers need to unwind an ASX short position under volume-participation caps. Built for official ASIC T+4 short data.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "ASX short squeeze calculator",
    "days to cover calculator ASX",
    "short interest unwind calculator",
    "ASX short covering simulator",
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
    q: "How is Days-to-Cover calculated for ASX stocks?",
    a: "Days-to-Cover divides reported ASIC short shares by the stock's 20-day average daily trading volume. Applying a realistic participation cap (for example 15%–25% of daily volume) estimates how many sessions a crowded short position takes to exit without dominating tape volume.",
  },
  {
    q: "Why does ASIC short interest carry a T+4 lag?",
    a: "Under ASIC Regulatory Guide 196, short sellers report net positions the next trading morning and ASIC publishes aggregated market totals four trading days after the trade date.",
  },
];

export default async function ShortSqueezeCalculatorPage() {
  const data = await loadCalculatorData();

  const breadcrumbs = [
    { name: "Home", url: siteConfig.url },
    { name: "Calculators", url: `${siteConfig.url}/calculators` },
    { name: "Short Squeeze Simulator", url: PAGE_URL },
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
        keywords={["ASX short squeeze calculator", "days to cover calculator"]}
        dataSource="ASIC"
        dataFrequency="daily"
      />
      <div className="space-y-8">
        <Breadcrumbs
          items={[
            { label: "Calculators", href: "/calculators" },
            { label: "Short Squeeze Simulator", href: "/calculators/short-squeeze" },
          ]}
        />
        <section className="border-b border-border/40 pb-6 space-y-2">
          <p className={cn(eyebrow, "font-medium")}>Short-Squeeze Modelling</p>
          <h1 className={pageTitle}>{TITLE}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground leading-relaxed">
            Stress-test short-covering unwind pressure on any ASX stock. Adjust
            shares short, 20-day average volume, and participation ceilings to
            estimate realistic cover days.
          </p>
          <div className="flex flex-wrap gap-3 pt-1 text-xs text-muted-foreground">
            <Link href="/battlegrounds" className="text-primary hover:underline">
              Live Squeeze Radar →
            </Link>
            <Link href="/calculators/reverse-dcf" className="hover:text-foreground hover:underline">
              Reverse-DCF Calculator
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
          <CalculatorsClient {...data} defaultTab="squeeze" />
        </Suspense>

        <section className="rounded-lg border border-border bg-card p-5 space-y-3">
          <h2 className="text-base font-semibold">Short-squeeze calculator FAQ</h2>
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
