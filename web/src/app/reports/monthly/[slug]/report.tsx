import { notFound } from "next/navigation";
import { siteConfig } from "~/@/config/site";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import {
  getEnhancedWeeklyReportDataStrict,
  getMonthlyReportDataStrict,
} from "~/app/actions/reports/getReportData";

/** What a monthly report says and how it is described to machines, for both looks of the page. */

export function formatMonthTitle(slug: string): string {
  const date = new Date(`${slug}-01T00:00:00`);
  return date.toLocaleDateString("en-AU", { month: "long", year: "numeric" });
}

export function formatDate(dateStr: string): string {
  const date = new Date(dateStr + "T00:00:00");
  return date.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
  });
}

export async function loadMonthlyReport(slug: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(slug)) {
    notFound();
  }

  const [rawData, enhanced] = await Promise.all([
    getMonthlyReportDataStrict(slug),
    getEnhancedWeeklyReportDataStrict(slug),
  ]);

  // Only successful double-absence is a 404. A transient failure has already
  // thrown so the empty fallback can never enter the rendered page cache.
  if (!enhanced && rawData.topStocks.length === 0) {
    notFound();
  }
  const data = rawData;

  const monthTitle = formatMonthTitle(slug);
  const hasNarrative = !!enhanced?.narrative?.openingHook;
  const topStock = data.topStocks[0];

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
  const marketStats = enhanced?.marketStats;
  const industryBreakdown = enhanced?.industryBreakdown ?? [];
  const validCodes = Array.from(
    new Set([
      ...displayTopStocks.map((s) => s.code),
      ...risers.map((m) => m.code),
      ...fallers.map((m) => m.code),
    ]),
  );

  const breadcrumbItems = [
    { label: "Reports", href: "/reports" },
    { label: monthTitle, href: `/reports/monthly/${slug}` },
  ];

  const breadcrumbsSchema = [
    { name: "Home", url: siteConfig.url },
    { name: "Reports", url: `${siteConfig.url}/reports` },
    { name: monthTitle, url: `${siteConfig.url}/reports/monthly/${slug}` },
  ];

    // Citation markers ([ref-N]/[report-N]) from the grounding pipeline must
  // not leak into structured data.
  const cleanSummary = (enhanced?.summary ?? "")
    .replace(/\[(?:ref|report)-\d+\]/g, "")
    .replace(/\s+/g, " ")
    .trim() || undefined;

  // Publication date: the last ASIC data date covered by the report, falling
  // back to the last calendar day of the month when market data is lagging.
  // Google drops Article rich results entirely without a datePublished.
  const monthEndDate =
    data.dates[data.dates.length - 1] ??
    (() => {
      const [y, m] = slug.split("-").map(Number);
      if (!y || !m) return undefined;
      return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    })();

  const articleSchema = hasNarrative ? {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: enhanced?.headline ?? `ASX Short Selling Report: ${monthTitle}`,
    description: cleanSummary,
    ...(monthEndDate
      ? { datePublished: monthEndDate, dateModified: monthEndDate }
      : {}),
    inLanguage: "en-AU",
    isAccessibleForFree: true,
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
      name: "Monthly ASX Short Selling Reports",
      url: `${siteConfig.url}/reports`,
    },
    mainEntityOfPage: `${siteConfig.url}/reports/monthly/${slug}`,
    image: [siteConfig.ogImage],
  } : null;

  return {
    data,
    enhanced,
    monthTitle,
    hasNarrative,
    topStock,
    displayTopStocks,
    risers,
    fallers,
    faqs,
    marketStats,
    industryBreakdown,
    validCodes,
    breadcrumbItems,
    breadcrumbsSchema,
    articleSchema,
  };
}

export type MonthlyReport = Awaited<ReturnType<typeof loadMonthlyReport>>;

export function MonthlyReportSchema({ report }: { report: MonthlyReport }) {
  const { monthTitle, displayTopStocks, breadcrumbsSchema, articleSchema } = report;
  return (
    <>
      <BreadcrumbListSchema items={breadcrumbsSchema} />
      {articleSchema && (
        <JsonLd data={articleSchema} />
      )}
      {/* FAQPage schema removed — only eligible for government/healthcare sites since Aug 2023 */}
      <ItemListStructuredData
        name={`Top Shorted ASX Stocks — ${monthTitle}`}
        description={`The most shorted stocks on the ASX for ${monthTitle}`}
        items={displayTopStocks.slice(0, 10).map((s) => ({
          name: `${s.code} — ${s.name}`,
          url: `${siteConfig.url}/shorts/${s.code}`,
          description: `${s.shortPct.toFixed(2)}% short interest`,
        }))}
      />
    </>
  );
}
