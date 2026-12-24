import { type Metadata } from "next";
import { Suspense } from "react";
import dynamic from "next/dynamic";
import { siteConfig } from "~/@/config/site";
import { pageTitle } from "~/@/lib/typography";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { ScreenerFallback } from "./screener-fallback";
import { JsonLd } from "~/@/components/seo/json-ld";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";

const ScreenerPageClient = dynamic(
  () =>
    import("./screener-page-client").then((mod) => mod.ScreenerPageClient),
  {
    loading: () => <ScreenerSkeleton />,
    ssr: true,
  },
);

// Event-driven ISR: 1h safety net, busted on-demand by short-data-sync and
// pre-warmed via /api/static-pages/warm-cache?mode=shorts. Canonicalising
// ?preset=* onto /screener stops preset query strings from splitting search
// equity or forcing per-request dynamic SSR.
export const revalidate = 3600;

const SCREENER_TITLE = "ASX Short Interest Screener — Free Stock Filters";
const SCREENER_DESCRIPTION =
  "Screen ASX stocks using short positions, days to cover, price changes, fundamentals, director trades, and news sentiment. Pre-built presets for short squeeze candidates, dividend pressure, and hard-to-cover stocks.";

export const metadata: Metadata = {
  title: SCREENER_TITLE,
  description: SCREENER_DESCRIPTION,
  // Screener-intent terms only. This page inherits the site-level keyword
  // set otherwise, which is the homepage's head-term list and says nothing
  // about screening.
  keywords: [
    "ASX short interest screener",
    "stock screener Australia",
    "ASX stock screener",
    "short squeeze candidates ASX",
    "days to cover screener",
    "screen ASX stocks by short interest",
    "high short interest stocks ASX",
    "ASX stock filters",
  ],
  openGraph: {
    title: SCREENER_TITLE,
    description: SCREENER_DESCRIPTION,
    url: `${siteConfig.url}/screener`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
    // No `images` key: this route ships its own opengraph-image.tsx and an
    // explicit `images` here would SHADOW the file convention.
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: SCREENER_TITLE,
    description: SCREENER_DESCRIPTION,
  },
  alternates: {
    canonical: `${siteConfig.url}/screener`,
    languages: {
      "en-AU": `${siteConfig.url}/screener`,
      "x-default": `${siteConfig.url}/screener`,
    },
  },
};

function ScreenerSkeleton() {
  return (
    <div className="container mx-auto px-4 py-6 max-w-7xl">
      <div className="space-y-6">
        {/* Header */}
        <div className="space-y-2">
          <div className="h-8 w-48 bg-muted animate-pulse rounded" />
          <div className="h-4 w-96 bg-muted animate-pulse rounded" />
        </div>
        {/* Presets */}
        <div className="flex gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-8 w-40 bg-muted animate-pulse rounded-full"
            />
          ))}
        </div>
        {/* Table skeleton */}
        <div className="border rounded-lg">
          <div className="h-12 bg-muted/50 border-b" />
          {Array.from({ length: 10 }).map((_, i) => (
            <div
              key={i}
              className="h-12 border-b last:border-b-0 flex items-center px-4"
            >
              <div className="h-4 w-full bg-muted animate-pulse rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Stock Screener", url: `${siteConfig.url}/screener` },
];

const webApplicationSchema = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "ASX Stock Screener",
  description:
    "Screen ASX stocks by short interest, price changes, director trades, and news sentiment using official ASIC data.",
  url: `${siteConfig.url}/screener`,
  applicationCategory: "FinanceApplication",
  operatingSystem: "All",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "AUD",
  },
  provider: {
    "@type": "Organization",
    name: siteConfig.name,
    url: siteConfig.url,
  },
};

export default function ScreenerPage() {
  return (
    <main className="min-h-[calc(100vh-4rem)]">
      <BreadcrumbListSchema items={breadcrumbs} />
      <JsonLd data={webApplicationSchema} />
      <div className="container mx-auto px-4 pt-6 pb-2 max-w-7xl">
        <h1 className={pageTitle}>
          ASX Short Interest Screener
        </h1>
        <p className="text-muted-foreground mt-2 max-w-2xl text-sm leading-relaxed">
          Filter and screen ASX-listed stocks by short interest levels, price
          movements, director trades, and news sentiment. Use pre-built presets
          to find short squeeze candidates, dividend stocks under pressure, or
          hard-to-cover positions. All data is sourced from official ASIC short
          position reports, updated daily with a T+4 trading day delay.
        </p>
      </div>
      <ScreenerFallback />
      <Suspense fallback={<ScreenerSkeleton />}>
        <ScreenerPageClient />
      </Suspense>
      <div className="container mx-auto px-4 py-8 max-w-7xl">
        <DigestSubscribeStrip context="screener" />
      </div>
    </main>
  );
}
