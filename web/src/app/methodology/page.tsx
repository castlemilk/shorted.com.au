import { type Metadata } from "next";
import { pageTitle } from "~/@/lib/typography";
import { siteConfig } from "~/@/config/site";
import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { MethodologyBody, MethodologySchema } from "./body";

export const metadata: Metadata = {
  title: "Methodology — How Shorted Processes ASIC Short Position Data",
  description:
    "How Shorted.com.au ingests, validates, and publishes ASIC short position data for ASX-listed securities. T+4 delay, data coverage, refresh cadence, calculation methods, and known limitations.",
  keywords: [
    "Shorted methodology",
    "ASIC short position methodology",
    "how Shorted calculates short interest",
    "T+4 delay explained",
    "ASX short position reporting",
    "ASIC data processing",
    "reportable short position threshold",
    "percent of total product in issue",
  ],
  openGraph: {
    title:
      "Methodology — How Shorted Processes ASIC Short Position Data",
    description:
      "Data sources, T+4 delay, calculation methods, and limitations behind Shorted.com.au's ASIC short position tracking.",
    url: `${siteConfig.url}/methodology`,
    siteName: siteConfig.name,
    type: "article",
    locale: "en_AU",
    // No `images` key: this route ships its own opengraph-image.tsx and an
    // explicit `images` here would SHADOW the file convention.
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title:
      "Methodology — How Shorted Processes ASIC Short Position Data",
    description:
      "Data sources, T+4 delay, calculation methods, and limitations.",
  },
  alternates: {
    canonical: `${siteConfig.url}/methodology`,
    languages: {
      "en-AU": `${siteConfig.url}/methodology`,
      "en": `${siteConfig.url}/methodology`,
      "x-default": `${siteConfig.url}/methodology`,
    },
  },
};

export default function MethodologyPage() {
  return (
    <main className="min-h-screen">
      <BreadcrumbStructuredData
        items={[{ label: "Methodology", href: "/methodology" }]}
      />
      <MethodologySchema />
      <div className="container mx-auto max-w-3xl px-4 py-8">
        <div className="mb-6">
          <Breadcrumbs items={[{ label: "Methodology", href: "/methodology" }]} />
        </div>

        <article className="prose prose-neutral dark:prose-invert max-w-none">
          <h1 className={pageTitle}>
            Methodology
          </h1>
          <p className="mt-2 text-muted-foreground">
            How Shorted ingests, validates, and publishes short position data
            for ASX-listed securities. Updated 12 December 2026.
          </p>

          <MethodologyBody />
        </article>
      </div>
    </main>
  );
}
