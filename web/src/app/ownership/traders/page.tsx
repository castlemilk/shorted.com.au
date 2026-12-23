import Link from "next/link";
import { AUSTRALIAN_INVESTORS_PATH } from "~/@/lib/ownership/australian-investors";
import type { Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { TraderDirectory } from "~/@/components/ownership/traders/trader-directory";
import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { TRADERS_PATH } from "~/@/lib/ownership/traders";
import { lede, pageTitle } from "~/@/lib/typography";

export const revalidate = 21600;
const PAGE_URL = `${siteConfig.url}${TRADERS_PATH}`;
export const metadata: Metadata = {
  title: "Trader profiles and disclosed holdings",
  description:
    "Find investment managers, ASX directors and people named in Australian shareholder registers and substantial holding notices.",
  openGraph: {
    title: "Trader profiles and disclosed holdings | Shorted",
    description:
      "Find investment managers, ASX directors and people named in Australian shareholder registers and substantial holding notices.",
    url: PAGE_URL,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "Trader profiles and disclosed holdings | Shorted",
    description:
      "Find investment managers, ASX directors and people named in Australian shareholder registers and substantial holding notices.",
  },
  alternates: { canonical: PAGE_URL },
};

export default function TradersPage() {
  const crumbs = [
    { label: "Ownership", href: "/ownership" },
    { label: "Traders", href: TRADERS_PATH },
  ];
  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Trader profiles and disclosed holdings",
    description:
      "Directory of investment managers, ASX directors and named Australian shareholders.",
    url: PAGE_URL,
  };
  return (
    <DashboardLayout>
      <BreadcrumbStructuredData items={crumbs} />
      <JsonLd data={collectionSchema} />
      <LLMMeta
        title="Trader profiles and disclosed holdings"
        description="Directory of investment managers, ASX directors and people named in Australian shareholder registers."
        keywords={["ASX trader profiles", "Australian investors", "substantial shareholders"]}
        url={PAGE_URL}
        dataSource="ASX Announcements & SEC 13F"
        dataFrequency="daily"
      />
      <div className="mx-auto max-w-6xl space-y-8">
        <Breadcrumbs items={crumbs} prefetch={false} />
        <header>
          <h1 className={pageTitle}>Trader profiles</h1>
          <p className={lede}>
            Follow an investment manager through their firm’s holdings, or find
            a director’s disclosed transactions in an ASX company.
          </p>
        </header>
        <Link href={AUSTRALIAN_INVESTORS_PATH} prefetch={false} className="block rounded-md border-l-2 border-primary bg-muted/30 px-5 py-4 hover:bg-muted/50">
          <span className="font-serif text-xl font-semibold text-primary">Australian investor tracker →</span>
          <span className="mt-1 block text-sm text-muted-foreground">Find named holders in ASX filings and annual top-20 registers. Save the people you follow.</span>
        </Link>
        <TraderDirectory />
      </div>
    </DashboardLayout>
  );
}
