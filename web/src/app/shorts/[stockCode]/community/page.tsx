import { type Metadata } from "next";
import { notFound } from "next/navigation";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { CommunityTab } from "~/@/components/company/community/community-tab";
import { buildCommunityPromptSeeds } from "~/@/lib/community/prompt-seeds";
import { stockTabMetadata } from "~/@/lib/seo/stock-tab-metadata";
import { stockTabTitle } from "~/@/lib/seo/stock-tab-title";
import { stockTabHref, stockTabLabel } from "~/@/lib/stocks/stock-tabs";
import { getShortInterestDeltas } from "../short-interest-summary";
import { loadStockOrFail } from "../stock-page-data";
import { STOCK_CODE_PATTERN } from "../stock-page-shared";

// The list is client-fetched (volatile, session-aware), so the page is a
// static shell: no stock read of its own (the layout already validated the
// code against the API) and noindex (the thread pages beneath carry the
// crawlable text). A day: the shell holds only the layout's reads.
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}

interface PageProps {
  params: Promise<{ stockCode: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const code = (await params).stockCode.toUpperCase();
  return stockTabMetadata({
    code,
    tab: "community",
    title: (company) => stockTabTitle(code, "Community Discussion", company),
    description: (company) => `Research threads and pulse on ${company} (ASX:${code}) from the Shorted community.`,
    forceNoindex: true,
  });
}

export default async function CommunityPage({ params }: PageProps) {
  const code = (await params).stockCode.toUpperCase();
  if (!STOCK_CODE_PATTERN.test(code)) notFound();
  // Reuses layout-cached stock + daily short series reads (zero extra backend calls, preserves revalidate = 86400).
  const [stock, deltas] = await Promise.all([
    loadStockOrFail(code).catch(() => null),
    getShortInterestDeltas(code).catch(() => null),
  ]);
  const promptSeeds = stock
    ? buildCommunityPromptSeeds({
        stockCode: code,
        companyName: stock.name || undefined,
        percentageShorted: stock.percentageShorted ?? 0,
        change30d: deltas?.change30d ?? null,
        change7d: deltas?.change7d ?? null,
        peakPct: deltas?.peakPct ?? null,
        daysToCover: stock.daysToCover ?? null,
      })
    : undefined;
  return (
    <>
      <BreadcrumbStructuredData
        items={[
          { label: "Stocks", href: "/stocks" },
          { label: code, href: stockTabHref(code, "overview") },
          { label: stockTabLabel("community"), href: stockTabHref(code, "community") },
        ]}
      />
      {/* The island's lists print their own titles (Research Threads, Live
          Pulse), so the page adds only the h1, and keeps it out of sight. */}
      <h1 className="sr-only">{code} community</h1>
      <CommunityTab stockCode={code} promptSeeds={promptSeeds} />
    </>
  );
}
