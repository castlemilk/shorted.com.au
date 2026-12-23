import type { Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { AustralianInvestorDirectory } from "~/@/components/ownership/traders/australian-investor-directory";
import { MarqueeInvestorSpotlight } from "~/@/components/ownership/traders/marquee-investor-spotlight";
import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { AUSTRALIAN_INVESTORS_PATH } from "~/@/lib/ownership/australian-investors";
import { TRADERS_PATH } from "~/@/lib/ownership/traders";
import { pageTitle } from "~/@/lib/typography";
import { formatIsoDate } from "~/@/lib/strategies/format";
import { getInvestorDiscovery } from "~/app/actions/australianInvestors";
import { bailOnEmptyRender } from "~/app/actions/config";

export const revalidate = 21600;
const PAGE_URL = `${siteConfig.url}${AUSTRALIAN_INVESTORS_PATH}`;
export const metadata: Metadata = {
  title: "Australian investor tracker",
  description:
    "Find people named in ASX notices, annual top-20 registers and substantial shareholder lists. Follow their disclosed interests by issuer.",
  openGraph: {
    title: "Australian investor tracker | Shorted",
    description:
      "Find people named in ASX notices, annual top-20 registers and substantial shareholder lists.",
    url: PAGE_URL,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "Australian investor tracker | Shorted",
    description:
      "Find people named in ASX notices, annual top-20 registers and substantial shareholder lists.",
  },
  alternates: {
    canonical: PAGE_URL,
  },
};

export default async function AustralianInvestorsPage() {
  const feed = await getInvestorDiscovery();
  if (feed.status !== "complete") await bailOnEmptyRender();
  const crumbs = [
    { label: "Ownership", href: "/ownership" },
    { label: "Traders", href: TRADERS_PATH },
    { label: "Australian investors", href: AUSTRALIAN_INVESTORS_PATH },
  ];
  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Australian investor tracker",
    description:
      "Directory of shareholders named in ASX substantial holding notices and company annual reports.",
    url: PAGE_URL,
  };
  return (
    <DashboardLayout>
      <BreadcrumbStructuredData items={crumbs} />
      <JsonLd data={collectionSchema} />
      <LLMMeta
        title="Australian investor tracker"
        description="Shareholders named in ASX notices and company annual top-20 registers."
        keywords={["Australian investors", "ASX substantial holders", "ASX top 20 shareholders"]}
        url={PAGE_URL}
        dataSource="ASX Announcements"
        dataFrequency="daily"
        lastUpdated={feed.asOf || undefined}
      />
      <div className="mx-auto min-w-0 max-w-6xl space-y-4 sm:space-y-5">
        <Breadcrumbs items={crumbs} prefetch={false} />
        <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
          <div>
            <h1 className={pageTitle}>Australian investor tracker</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Shareholders named in ASX notices and company annual reports.
            </p>
          </div>
          {feed.asOf && (
            <p className="text-xs text-muted-foreground sm:text-right">
              Filings through{" "}
              <time
                className="text-foreground sm:mt-0.5 sm:block sm:text-sm"
                dateTime={feed.asOf}
              >
                {formatIsoDate(feed.asOf)}
              </time>
            </p>
          )}
        </header>
        {feed.status !== "complete" && <span data-isr-shell="empty" hidden />}
        <MarqueeInvestorSpotlight />
        <AustralianInvestorDirectory feed={feed} />
      </div>
    </DashboardLayout>
  );
}
