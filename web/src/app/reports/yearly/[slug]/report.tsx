import { notFound } from "next/navigation";
import { siteConfig } from "~/@/config/site";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { getEnhancedWeeklyReportDataStrict } from "~/app/actions/reports/getReportData";

/** What a yearly report says and how it is described to machines, for both looks of the page. */

export async function loadYearlyReport(slug: string) {
  if (!/^\d{4}$/.test(slug)) {
    notFound();
  }

  const enhanced = await getEnhancedWeeklyReportDataStrict(slug);

  if (!enhanced) {
    notFound();
  }

  const hasNarrative = !!enhanced.narrative?.openingHook;
  const risers = enhanced.risers ?? [];
  const fallers = enhanced.fallers ?? [];
  const faqs = enhanced.faqs ?? [];
  const marketStats = enhanced.marketStats;
  const displayTopStocks = enhanced.topShorted ?? [];
  const industryBreakdown = enhanced.industryBreakdown ?? [];
  const validCodes = Array.from(
    new Set([
      ...displayTopStocks.map((s) => s.code),
      ...risers.map((m) => m.code),
      ...fallers.map((m) => m.code),
    ]),
  );

  const breadcrumbItems = [
    { label: "Reports", href: "/reports" },
    { label: `${slug} Year in Review`, href: `/reports/yearly/${slug}` },
  ];

  const breadcrumbsSchema = [
    { name: "Home", url: siteConfig.url },
    { name: "Reports", url: `${siteConfig.url}/reports` },
    { name: `${slug} Year in Review`, url: `${siteConfig.url}/reports/yearly/${slug}` },
  ];

    // Citation markers ([ref-N]/[report-N]) from the grounding pipeline must
  // not leak into structured data.
  const cleanSummary = (enhanced?.summary ?? "")
    .replace(/\[(?:ref|report)-\d+\]/g, "")
    .replace(/\s+/g, " ")
    .trim() || undefined;

  const articleSchema = hasNarrative ? {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: enhanced.headline ?? `ASX Short Selling Year in Review: ${slug}`,
    description: cleanSummary,
    datePublished: `${slug}-12-31`,
    dateModified: `${slug}-12-31`,
    inLanguage: "en-AU",
    isAccessibleForFree: true,
    isPartOf: {
      "@type": "CreativeWorkSeries",
      name: "ASX Short Selling Year in Review",
      url: `${siteConfig.url}/reports`,
    },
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
    mainEntityOfPage: `${siteConfig.url}/reports/yearly/${slug}`,
    image: [siteConfig.ogImage],
  } : null;

  return {
    enhanced,
    hasNarrative,
    risers,
    fallers,
    faqs,
    marketStats,
    displayTopStocks,
    industryBreakdown,
    validCodes,
    breadcrumbItems,
    breadcrumbsSchema,
    articleSchema,
  };
}

export type YearlyReport = Awaited<ReturnType<typeof loadYearlyReport>>;

export function YearlyReportSchema({ report, slug }: { report: YearlyReport; slug: string }) {
  const { displayTopStocks, breadcrumbsSchema, articleSchema } = report;
  return (
    <>
      <BreadcrumbListSchema items={breadcrumbsSchema} />
      {articleSchema && (
        <JsonLd data={articleSchema} />
      )}
      {/* FAQPage schema removed — only eligible for government/healthcare sites since Aug 2023 */}
      <ItemListStructuredData
        name={`Top Shorted ASX Stocks — ${slug} Year End`}
        description={`The most shorted stocks on the ASX at the end of ${slug}`}
        items={displayTopStocks.slice(0, 10).map((s) => ({
          name: `${s.code} — ${s.name}`,
          url: `${siteConfig.url}/shorts/${s.code}`,
          description: `${s.shortPct.toFixed(2)}% short interest`,
        }))}
      />
    </>
  );
}
