import { notFound, permanentRedirect } from "next/navigation";
import { siteConfig } from "~/@/config/site";
import { WEEKLY_ARCHIVE_LIMIT } from "~/@/components/reports/week-navigation";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { resolveWeeklySlugParam, weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import {
  getEnhancedWeeklyReportDataStrict,
  getReportsListStrict,
  getStockFinancialHighlightsStrict,
  getWeeklyReportDataStrict,
  type StockFinancialHighlight,
} from "~/app/actions/reports/getReportData";

/** What a weekly report says and how it is described to machines, for both looks of the page. */

export function formatWeekTitle(slug: string): string {
  const match = slug.match(/^(\d{4})-W(\d{2})$/);
  if (!match?.[1] || !match[2]) return slug;
  return `Week ${parseInt(match[2])}, ${match[1]}`;
}

export function formatDate(dateStr: string): string {
  const date = new Date(dateStr + "T00:00:00");
  return date.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export async function loadWeeklyReport(rawSlug: string) {
  // Backstop for the redirect/404 already performed in generateMetadata.
  const resolved = resolveWeeklySlugParam(rawSlug);
  if (!resolved) {
    notFound();
  }
  if (!resolved.canonical) {
    permanentRedirect(weeklyReportPath(resolved.dbSlug));
  }
  const slug = resolved.dbSlug;

  // Strict data accessors distinguish definitive absence from an unavailable
  // API in both metadata and the body; failures must abort cache generation.
  // publishedWeekly drives the prev/next pagination below. It's the same
  // 1h-cached ListReports call the /reports index makes (and it already
  // filters headline-less partial rows), so the neighbours we link are weeks
  // that definitely rendered — not blind week arithmetic into gaps. It
  // A failed archive fetch must not bake navigation into unpublished gaps.
  const [rawData, enhanced, publishedWeekly] = await Promise.all([
    getWeeklyReportDataStrict(slug),
    getEnhancedWeeklyReportDataStrict(slug),
    getReportsListStrict("weekly", WEEKLY_ARCHIVE_LIMIT),
  ]);
  if (!enhanced && rawData.topStocks.length === 0) {
    notFound();
  }

  // A published narrative can outrun the successfully fetched snapshot in
  // the ASIC T+4 lag window; its own top-stock snapshot remains renderable.
  const data = rawData;

  // financialHighlights depends on topStocks (falls back to the narrative's
  // own top-shorted list when market data is lagging).
  const topCodes = (
    data.topStocks.length > 0
      ? data.topStocks.slice(0, 20).map((s) => s.code)
      : (enhanced?.topShorted ?? []).slice(0, 20).map((s) => s.code)
  );
  const financialHighlights = topCodes.length > 0
    ? await getStockFinancialHighlightsStrict(topCodes)
    : ({} as Record<string, StockFinancialHighlight[]>);

  const weekTitle = formatWeekTitle(slug);
  const hasNarrative = !!enhanced?.narrative?.openingHook;
  const weeklySlugs = publishedWeekly.map((r) => r.slug);

  const breadcrumbItems = [
    { label: "Reports", href: "/reports" },
    { label: "Weekly", href: "/reports/weekly" },
    { label: weekTitle, href: weeklyReportPath(slug) },
  ];

  const breadcrumbsSchema = [
    { name: "Home", url: siteConfig.url },
    { name: "Reports", url: `${siteConfig.url}/reports` },
    { name: "Weekly Reports", url: `${siteConfig.url}/reports/weekly` },
    { name: weekTitle, url: `${siteConfig.url}${weeklyReportPath(slug)}` },
  ];

  const topStock = data.topStocks[0];

  // Use enhanced data if available, otherwise fall back to basic data
  const displayTopStocks = enhanced?.topShorted ?? data.topStocks.slice(0, 10).map((s, i) => ({
    rank: i + 1,
    code: s.code,
    name: s.name,
    shortPct: s.shortPercent,
    wowChange: 0,
    industry: s.industry,
  }));

  const risers = enhanced?.risers ?? [];
  const fallers = enhanced?.fallers ?? [];
  const faqs = enhanced?.faqs ?? [];
  const citations = enhanced?.citations ?? [];
  const marketStats = enhanced?.marketStats;
  const industryBreakdown = enhanced?.industryBreakdown ?? [];

  // Article schema for SEO (when narrative exists)
    // Citation markers ([ref-N]/[report-N]) from the grounding pipeline must
  // not leak into structured data.
  const cleanSummary = (enhanced?.summary ?? "")
    .replace(/\[(?:ref|report)-\d+\]/g, "")
    .replace(/\s+/g, " ")
    .trim() || undefined;

  const canonicalUrl = `${siteConfig.url}${weeklyReportPath(slug)}`;
  // NewsArticle (not plain Article): the weekly series competes on freshness
  // SERPs where the ranking incumbents all carry NewsArticle markup.
  const articleSchema = hasNarrative ? {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: enhanced?.headline ?? `The 10 Most Shorted ASX Stocks — ${weekTitle}`,
    alternativeHeadline: `The 10 Most Shorted ASX Stocks — ${weekTitle}`,
    description: cleanSummary,
    // Organization author only — "Shorted AI Research" is not a Person, and
    // Google's guidance requires author to accurately represent authorship.
    author: [
      {
        "@type": "Organization",
        name: siteConfig.name,
        url: siteConfig.url,
      },
    ],
    publisher: {
      "@type": "Organization",
      name: siteConfig.name,
      url: siteConfig.url,
      logo: { "@type": "ImageObject", url: siteConfig.logo.url, width: siteConfig.logo.width, height: siteConfig.logo.height },
    },
    isPartOf: {
      "@type": "CreativeWorkSeries",
      name: "The 10 Most Shorted ASX Stocks — Weekly Series",
      url: `${siteConfig.url}/reports`,
    },
    articleSection: "Short Selling",
    inLanguage: "en-AU",
    isAccessibleForFree: true,
    mainEntityOfPage: canonicalUrl,
    image: [siteConfig.ogImage],
  } : null;

  return {
    slug,
    data,
    enhanced,
    topCodes,
    financialHighlights,
    weekTitle,
    hasNarrative,
    weeklySlugs,
    breadcrumbItems,
    breadcrumbsSchema,
    topStock,
    displayTopStocks,
    risers,
    fallers,
    faqs,
    citations,
    marketStats,
    industryBreakdown,
    articleSchema,
  };
}

export type WeeklyReport = Awaited<ReturnType<typeof loadWeeklyReport>>;

export function WeeklyReportSchema({ report }: { report: WeeklyReport }) {
  const { slug, data, weekTitle, displayTopStocks, breadcrumbsSchema, articleSchema } = report;
  return (
    <>
      <BreadcrumbListSchema items={breadcrumbsSchema} />
      {articleSchema && (
        <JsonLd data={articleSchema} />
      )}
      {/* FAQPage schema removed — only eligible for government/healthcare sites since Aug 2023 */}
      <ItemListStructuredData
        name={`Top Shorted ASX Stocks — ${weekTitle}`}
        description={`The most shorted stocks on the ASX for ${weekTitle}`}
        items={displayTopStocks.slice(0, 10).map((s) => ({
          name: `${s.code} — ${s.name}`,
          url: `${siteConfig.url}/shorts/${s.code}`,
          description: `${s.shortPct.toFixed(2)}% short interest`,
        }))}
      />
      <DatasetStructuredData
        datasetInfo={{
          name: `ASX Short Positions — ${weekTitle}`,
          description: `ASIC short position data for ASX-listed companies during ${weekTitle}`,
          url: `${siteConfig.url}${weeklyReportPath(slug)}`,
          datePublished: null,
          temporalCoverage: `${data.startDate}/${data.endDate}`,
        }}
      />
    </>
  );
}
