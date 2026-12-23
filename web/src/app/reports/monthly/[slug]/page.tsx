import { type Metadata } from "next";
import { cn } from "~/@/lib/utils";
import { pageTitle, sectionTitle, eyebrow } from "~/@/lib/typography";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  TrendingDown,
  TrendingUp,
  ArrowLeft,
  Calendar,
} from "lucide-react";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Badge } from "~/@/components/ui/badge";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { CitationFootnotes } from "~/@/components/reports/citation-renderer";
import { LinkifiedNarrative } from "~/@/components/reports/linkified-narrative";
import { MoversTable } from "~/@/components/reports/movers-table";
import { StatTile } from "~/@/components/reports/stat-tile";
import { TopStocksTable } from "~/@/components/reports/top-stocks-table";
import { IndustryBreakdown } from "~/@/components/reports/industry-breakdown";
import {
  getMonthlyReportDataStrict,
  getEnhancedWeeklyReportDataStrict,
} from "~/app/actions/reports/getReportData";
import { JsonLd } from "~/@/components/seo/json-ld";

interface PageProps {
  params: Promise<{ slug: string }>;
}

// Generate on demand and invalidate via report-<slug> / shorts-data when
// publication or ASIC corrections change the cached inputs.
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

function formatMonthTitle(slug: string): string {
  const date = new Date(`${slug}-01T00:00:00`);
  return date.toLocaleDateString("en-AU", { month: "long", year: "numeric" });
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr + "T00:00:00");
  return date.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
  });
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(slug)) {
    notFound();
  }
  const monthTitle = formatMonthTitle(slug);

  // Hard-404 guard (in generateMetadata so notFound() commits a real HTTP
  // 404 — the body's guard fires mid-stream and can only soft-404). Only
  // DEFINITIVE absence 404s: strict narrative fetch returned null (report
  // genuinely unpublished, not a backend blip) AND market data succeeded
  // with zero rows. Transient failures abort generation so an existing good
  // page stays cached. Mirrors weekly/[slug].
  const [enhanced, data] = await Promise.all([
    getEnhancedWeeklyReportDataStrict(slug),
    getMonthlyReportDataStrict(slug),
  ]);
  if (!enhanced && data.topStocks.length === 0) {
    notFound();
  }
  const headline = enhanced?.headline;

  // The document title is the query-matching series form, as the weekly's is;
  // the editorial headline stays the H1 and titles the social card. Titled by
  // the headline, the published months rendered at 70-86 characters ("BAP
  // shorts hit the eject button — while BOE and IPX crash the top 10 |
  // Shorted", 2026-10-21) and were cut off in results without the month or
  // the query in them.
  const title = `ASX Short Selling Report: ${monthTitle}`;
  const socialTitle = headline ?? title;
  const description = enhanced?.summary
    ?? `Monthly short selling report for the ASX — ${monthTitle}. Top shorted stocks, industry analysis, and aggregate short interest from official ASIC data.`;

  const noindex = !headline;

  return {
    title,
    description,
    // Omitted, never undefined, when indexable: Next merges metadata with
    // `for (key in source)`, so an own `robots: undefined` replaces the root
    // layout's robots (and its googleBot max-image-preview / max-snippet
    // directives) with nothing. Absent, the page inherits them.
    ...(noindex
      ? {
          robots: {
            index: false,
            follow: true,
            googleBot: { index: false, follow: true },
          },
        }
      : {}),
    keywords: [
      `ASX short selling report ${monthTitle}`,
      `monthly short interest ${monthTitle}`,
      "ASX short positions monthly",
      "ASIC monthly report",
    ],
    openGraph: {
      title: socialTitle,
      description,
      url: `${siteConfig.url}/reports/monthly/${slug}`,
      siteName: siteConfig.name,
      type: "article",
      locale: "en_AU",
      // NO `images` key on purpose: this route ships its own
      // opengraph-image.tsx rendering the month's real data, and an explicit
      // `images` here SHADOWS the file convention. It used to point at the
      // generic /reports card, so the bespoke generator was dead code.
      images: [
        {
          url: `${siteConfig.url}/reports/monthly/${slug}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: `ASX Short Selling Monthly Report — ${monthTitle}`,
        },
      ],
    },
    twitter: {
      site: "@shorted___",
      creator: "@shorted___",
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: [`${siteConfig.url}/reports/monthly/${slug}/opengraph-image`],
    },
    alternates: {
      canonical: `${siteConfig.url}/reports/monthly/${slug}`,
      languages: {
        "en-AU": `${siteConfig.url}/reports/monthly/${slug}`,
        "x-default": `${siteConfig.url}/reports/monthly/${slug}`,
      },
    },
  };
}

export default async function MonthlyReportPage({ params }: PageProps) {
  const { slug } = await params;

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

  return (
    <DashboardLayout>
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

      <div className="space-y-8">
        <div className="mb-4">
          <Breadcrumbs items={breadcrumbItems} />
        </div>

        <Link
          href="/reports"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All Reports
        </Link>

        {/* Hero */}
        <section className="border-b border-border/40 pb-8">
          <p className={cn(eyebrow, "mb-3 font-medium")}>
            Monthly Report · {monthTitle}
          </p>
          <h1 className={cn(pageTitle, "leading-[1.1]")}>
            {hasNarrative ? enhanced.headline : "Monthly Short Selling Report"}
          </h1>
          {hasNarrative && enhanced.summary && (
            <p className="mt-4 max-w-prose font-serif text-lg leading-relaxed text-muted-foreground">
              {enhanced.summary}
            </p>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            By <span className="font-medium text-foreground">Shorted AI Research</span>{" "}
            (AI-assisted narrative)
            {" · "}
            Reporting period: {monthTitle} ({data.dates.length} trading days)
            {" · "}
            Sourced from official ASIC short position reports (T+4 delay).{" "}
            <Link href="/methodology" prefetch={false} className="underline hover:no-underline">
              Methodology
            </Link>
            {" · "}
            <Link href="/disclaimer#report-corrections" className="underline hover:no-underline">
              Corrections
            </Link>
            {" · "}
            <Link href="/disclaimer" prefetch={false} className="underline hover:no-underline">
              Not financial advice
            </Link>
            .
          </p>
        </section>

        {/* Stats */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <StatTile
            label="Stocks Shorted"
            value={String(marketStats?.totalStocksShorted ?? data.totalStocksShorted)}
          />
          <StatTile
            label="Most Shorted"
            value={
              marketStats
                ? `${marketStats.maxShortPct.toFixed(2)}%`
                : topStock
                  ? `${topStock.shortPercent.toFixed(2)}%`
                  : "—"
            }
            sub={marketStats?.maxShortCode ?? topStock?.code}
          />
          {marketStats ? (
            <>
              <StatTile
                label="Avg Short %"
                value={`${marketStats.avgShortPct.toFixed(2)}%`}
                delta={marketStats.wowAvgChange}
                deltaSuffix=" pp"
                sub={
                  marketStats.riserCount > 0 || marketStats.fallerCount > 0
                    ? `${marketStats.riserCount} up · ${marketStats.fallerCount} down`
                    : undefined
                }
              />
              {marketStats.medianShortPct > 0 && (
                <StatTile
                  label="Median Short %"
                  value={`${marketStats.medianShortPct.toFixed(2)}%`}
                />
              )}
              {marketStats.stocksAbove10Pct > 0 && (
                <StatTile
                  label="Above 10% Short"
                  value={String(marketStats.stocksAbove10Pct)}
                  sub={
                    marketStats.stocksAbove5Pct > 0
                      ? `${marketStats.stocksAbove5Pct} above 5%`
                      : undefined
                  }
                />
              )}
            </>
          ) : null}
          <StatTile label="Trading Days" value={String(data.dates.length)} />
        </section>

        {/* Opening Analysis */}
        {hasNarrative && enhanced.narrative.openingHook && (
          <section className="border-l-2 border-border pl-5 md:pl-6">
            <h2 className={cn(sectionTitle, "mb-3")}>
              This Month&apos;s Analysis
            </h2>
            <p className="max-w-prose text-[15px] leading-7 text-foreground/90">
              <LinkifiedNarrative
                text={enhanced.narrative.openingHook}
                validCodes={validCodes}
                citations={enhanced.citations ?? []}
              />
            </p>
            {enhanced.narrative.topAnalysis && (
              <p className="mt-4 max-w-prose text-[15px] leading-7 text-foreground/80">
                <LinkifiedNarrative
                  text={enhanced.narrative.topAnalysis}
                  validCodes={validCodes}
                  citations={enhanced.citations ?? []}
                />
              </p>
            )}
          </section>
        )}

        {/* Daily Snapshots */}
        {data.dates.length > 0 && (
          <section>
            <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              Daily Snapshots
            </h2>
            <div className="flex flex-wrap gap-2">
              {data.dates.map((date) => (
                <Link key={date} href={`/market/${date}`} prefetch={false}>
                  <Badge variant="outline" className="hover:bg-primary/10 cursor-pointer">
                    {formatDate(date)}
                  </Badge>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Top Stocks Table */}
        <section>
          <h2 className="text-xl font-semibold mb-4">
            Top Shorted Stocks This Month
          </h2>
          <TopStocksTable
            stocks={displayTopStocks.slice(0, 20)}
            changeLabel="MoM"
            showChange={!!enhanced}
          />
        </section>

        {/* Biggest Risers */}
        {risers.length > 0 && (
          <section>
            <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-red-500 uplift:text-loss" />
              Biggest Risers
            </h2>
            <p className="text-sm text-muted-foreground mb-3">
              Stocks with the largest increase in short interest this month.
            </p>
            <MoversTable movers={risers} type="risers" />
          </section>
        )}

        {/* Biggest Fallers */}
        {fallers.length > 0 && (
          <section>
            <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
              <TrendingDown className="h-5 w-5 text-green-500 uplift:text-gain" />
              Biggest Fallers
            </h2>
            <p className="text-sm text-muted-foreground mb-3">
              Stocks with the largest decrease in short interest this month.
            </p>
            <MoversTable movers={fallers} type="fallers" />
          </section>
        )}

        {/* Movers Analysis */}
        {hasNarrative && enhanced.narrative.moversAnalysis && (
          <section className="border-l-2 border-border pl-5 md:pl-6">
            <h2 className={cn(sectionTitle, "mb-3")}>
              Movers Analysis
            </h2>
            <p className="max-w-prose text-[15px] leading-7 text-foreground/80">
              <LinkifiedNarrative
                text={enhanced.narrative.moversAnalysis}
                validCodes={validCodes}
                citations={enhanced.citations ?? []}
              />
            </p>
          </section>
        )}

        {/* Industry Positioning — data first, then LLM commentary */}
        {(industryBreakdown.length > 0 ||
          (hasNarrative && enhanced.narrative.industryAnalysis)) && (
          <section>
            <h2 className="text-xl font-semibold mb-4">Industry Positioning</h2>
            {industryBreakdown.length > 0 && (
              <IndustryBreakdown industries={industryBreakdown} changeLabel="MoM" />
            )}
            {hasNarrative && enhanced.narrative.industryAnalysis && (
              <p className="mt-4 max-w-prose text-[15px] leading-7 text-foreground/80">
                <LinkifiedNarrative
                  text={enhanced.narrative.industryAnalysis}
                  validCodes={validCodes}
                  citations={enhanced.citations ?? []}
                />
              </p>
            )}
          </section>
        )}

        {/* Outlook */}
        {hasNarrative && enhanced.narrative.outlook && (
          <section className="border-t border-border/40 pt-6">
            <h2 className={cn(sectionTitle, "mb-3")}>
              Outlook
            </h2>
            <p className="max-w-prose text-[15px] leading-7 text-foreground/80">
              <LinkifiedNarrative
                text={enhanced.narrative.outlook}
                validCodes={validCodes}
                citations={enhanced.citations ?? []}
              />
            </p>
          </section>
        )}

        {/* Sources & Citations */}
        {hasNarrative && (enhanced.citations?.length ?? 0) > 0 && (
          <CitationFootnotes citations={enhanced.citations ?? []} />
        )}

        {/* FAQs */}
        {faqs.length > 0 && (
          <section>
            <h2 className="text-xl font-semibold mb-4">
              Frequently Asked Questions
            </h2>
            <div className="space-y-4">
              {faqs.map((faq, i) => (
                <div key={i} className="rounded-lg border border-border/60 bg-card/50 p-4">
                  <h3 className="font-semibold text-foreground mb-2">{faq.question}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{faq.answer}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Disclaimer */}
        <section className="text-xs text-muted-foreground border-t border-border/40 pt-4">
          <p>
            Data sourced from ASIC short position reports (T+4 delayed).
            This report is for informational purposes only and does not constitute financial advice.
            Short selling data may not reflect real-time market conditions.{" "}
            <Link href="/methodology" prefetch={false} className="underline hover:no-underline">
              Methodology
            </Link>
            {" · "}
            <Link href="/disclaimer#report-corrections" className="underline hover:no-underline">
              Report a correction
            </Link>
            .
          </p>
        </section>
      </div>
    </DashboardLayout>
  );
}
