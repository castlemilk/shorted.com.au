import { type Metadata } from "next";
import { pageTitle } from "~/@/lib/typography";
import { siteConfig } from "~/@/config/site";
import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { DisclaimerBody, DisclaimerSchema } from "./body";

export const metadata: Metadata = {
  title: "Disclaimer — General Information, Not Financial Advice",
  description:
    "Shorted.com.au provides general information about ASX short selling based on official ASIC data. It is not financial advice, not a recommendation, and no personal circumstances are considered.",
  keywords: [
    "Shorted disclaimer",
    "not financial advice",
    "general information only",
    "ASX data accuracy",
    "investment disclaimer",
  ],
  openGraph: {
    title: "Disclaimer — General Information, Not Financial Advice",
    description:
      "Terms of reliance for Shorted.com.au content: general information only, not personal financial advice.",
    url: `${siteConfig.url}/disclaimer`,
    siteName: siteConfig.name,
    type: "article",
    locale: "en_AU",
    images: [
      {
        url: siteConfig.ogImage,
        width: 1200,
        height: 630,
        alt: "Shorted disclaimer — not financial advice",
      },
    ],
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "Disclaimer — General Information, Not Financial Advice",
    description:
      "Terms of reliance for Shorted.com.au content: general information only, not personal financial advice.",
    images: [siteConfig.ogImage],
  },
  alternates: {
    canonical: `${siteConfig.url}/disclaimer`,
    languages: {
      "en-AU": `${siteConfig.url}/disclaimer`,
      "en": `${siteConfig.url}/disclaimer`,
      "x-default": `${siteConfig.url}/disclaimer`,
    },
  },
};

export default function DisclaimerPage() {
  return (
    <main className="min-h-screen">
      <BreadcrumbStructuredData
        items={[{ label: "Disclaimer", href: "/disclaimer" }]}
      />
      <DisclaimerSchema />
      <div className="container mx-auto max-w-3xl px-4 py-8">
        <div className="mb-6">
          <Breadcrumbs items={[{ label: "Disclaimer", href: "/disclaimer" }]} />
        </div>

        <article className="prose prose-neutral dark:prose-invert max-w-none">
          <h1 className={pageTitle}>
            Disclaimer
          </h1>
          <p className="mt-2 text-muted-foreground">
            Please read before relying on anything published on this site.
            Last updated 22 April 2026.
          </p>

          <DisclaimerBody />
        </article>
      </div>
    </main>
  );
}
