import { type Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Calendar } from "lucide-react";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { cn } from "~/@/lib/utils";
import { pageTitle, sectionTitle, eyebrow } from "~/@/lib/typography";
import { Card, CardContent } from "~/@/components/ui/card";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { StockLogo } from "~/@/components/reports/stock-logo";
import { type ReportListEntry } from "~/app/actions/reports/getReportData";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import { JsonLd } from "~/@/components/seo/json-ld";
import {
  formatMonthSlug,
  formatPeriod,
  formatReportDate,
  formatWeekSlug,
  loadReportsIndex,
  reportHref,
  stripCitationMarkers,
} from "./reports-index";

export const metadata: Metadata = {
  title: "ASX Short Selling Reports — Weekly & Monthly",
  description:
    "Weekly and monthly reports on ASX short selling activity. See top movers, industry trends, and aggregate short interest from official ASIC data.",
  keywords: [
    "ASX short selling reports",
    "weekly short interest report",
    "monthly short selling analysis",
    "ASIC short position reports",
    "Australian stock market reports",
  ],
  openGraph: {
    title: "ASX Short Selling Reports | Weekly & Monthly Analysis",
    description: "Weekly and monthly reports on ASX short selling activity.",
    url: `${siteConfig.url}/reports`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
    images: [
      {
        url: siteConfig.ogImage,
        width: 1200,
        height: 630,
        alt: "ASX Short Selling Reports - Weekly & Monthly Analysis",
      },
    ],
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "ASX Short Selling Reports | Weekly & Monthly Analysis",
    description: "Weekly and monthly reports on ASX short selling activity.",
    images: [siteConfig.ogImage],
  },
  alternates: {
    canonical: `${siteConfig.url}/reports`,
  },
};

export const revalidate = 21600;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Reports", url: `${siteConfig.url}/reports` },
];

function LogoCluster({
  report,
  max = 3,
}: {
  report: ReportListEntry;
  max?: number;
}) {
  const codes = report.topCodes.slice(0, max);
  if (codes.length === 0) return null;
  return (
    <span className="flex -space-x-1.5">
      {codes.map((code, i) => (
        <StockLogo
          key={code}
          code={code}
          logoUrl={report.topLogoUrls[i]}
          size="sm"
          className="rounded-full ring-2 ring-background"
        />
      ))}
    </span>
  );
}

function MaxShortChip({ report }: { report: ReportListEntry }) {
  if (!report.maxShortCode || report.maxShortPct <= 0) return null;
  return (
    <span className="inline-flex items-baseline gap-1 text-xs text-muted-foreground">
      <span
        aria-hidden="true"
        className="relative top-[-1px] inline-block h-1.5 w-1.5 rounded-full bg-red-500"
      />
      <span className="font-semibold tabular-nums text-foreground">
        {report.maxShortPct.toFixed(1)}%
      </span>
      {report.maxShortCode}
    </span>
  );
}

function FeaturedReportCard({ report }: { report: ReportListEntry }) {
  const summary = stripCitationMarkers(report.summary);
  const date = formatReportDate(report.reportDate);
  return (
    <Link href={reportHref(report)} prefetch={false} className="group block">
      <article className="rounded-lg border border-border/60 bg-card/50 p-6 transition-colors hover:border-primary/40 md:p-8">
        <p className={cn(eyebrow, "mb-3 font-medium")}>
          Latest weekly report · {formatPeriod(report)}
          {date ? ` · ${date}` : ""}
        </p>
        <h2 className="max-w-3xl font-serif text-2xl font-semibold leading-[1.1] tracking-tight transition-colors group-hover:text-primary md:text-3xl">
          {report.headline || `Weekly Short Selling Report — ${formatPeriod(report)}`}
        </h2>
        {summary && (
          <p className="mt-3 line-clamp-3 max-w-3xl font-serif text-base leading-relaxed text-muted-foreground">
            {summary}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
          {report.topCodes.length > 0 && (
            <span className="flex items-center gap-2">
              <LogoCluster report={report} max={5} />
              <span className="text-xs text-muted-foreground">
                {report.topCodes.slice(0, 3).join(" · ")}
              </span>
            </span>
          )}
          <MaxShortChip report={report} />
          {report.totalStocksShorted > 0 && (
            <span className="text-xs text-muted-foreground">
              <span className="font-semibold tabular-nums text-foreground">
                {report.totalStocksShorted}
              </span>{" "}
              stocks shorted
            </span>
          )}
          <span className="ml-auto hidden items-center gap-1 text-sm font-medium text-primary sm:inline-flex">
            Read report
            <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </div>
      </article>
    </Link>
  );
}

function ReportCard({ report }: { report: ReportListEntry }) {
  return (
    <Link href={reportHref(report)} prefetch={false} className="group block h-full">
      <article className="flex h-full flex-col rounded-lg border border-border/60 bg-card/50 p-4 transition-colors hover:border-primary/40">
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {formatPeriod(report)}
        </p>
        <h3 className="mt-1.5 line-clamp-2 text-sm font-semibold leading-snug transition-colors group-hover:text-primary">
          {report.headline || `${formatPeriod(report)} short selling report`}
        </h3>
        <div className="mt-auto flex items-center justify-between gap-3 pt-3">
          <LogoCluster report={report} />
          <MaxShortChip report={report} />
        </div>
      </article>
    </Link>
  );
}

function SlugCardGrid({
  slugs,
  hrefPrefix,
  formatLabel,
  hrefFor,
}: {
  slugs: string[];
  hrefPrefix: string;
  formatLabel: (slug: string) => string;
  /** Canonical-path builder override (weekly slugs don't join onto the prefix). */
  hrefFor?: (slug: string) => string;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
      {slugs.map((slug) => (
        <Link
          key={slug}
          href={hrefFor ? hrefFor(slug) : `${hrefPrefix}/${slug}`}
          prefetch={false}
          className="group"
        >
          <Card className="hover:border-primary/50 transition-colors h-full">
            <CardContent className="pt-4 pb-4 flex items-center justify-between">
              <p className="font-semibold group-hover:text-primary transition-colors">
                {formatLabel(slug)}
              </p>
              <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
            </CardContent>
          </Card>
        </Link>
      ))}
    </div>
  );
}

function ReportSection({
  title,
  reports,
  fallbackSlugs,
  hrefPrefix,
  formatLabel,
  maxItems,
  footnote,
  hrefFor,
}: {
  title: string;
  reports: ReportListEntry[];
  fallbackSlugs: string[];
  hrefPrefix: string;
  formatLabel: (slug: string) => string;
  maxItems: number;
  footnote?: string;
  hrefFor?: (slug: string) => string;
}) {
  const items = reports.slice(0, maxItems);
  const slugs = fallbackSlugs.slice(0, maxItems);
  if (items.length === 0 && slugs.length === 0) return null;
  return (
    <section>
      <h2 className={cn(sectionTitle, "mb-4 flex items-center gap-2")}>
        <Calendar className="h-5 w-5 text-primary" />
        {title}
      </h2>
      {items.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          {items.map((report) => (
            <ReportCard key={`${report.reportType}-${report.slug}`} report={report} />
          ))}
        </div>
      ) : (
        <SlugCardGrid
          slugs={slugs}
          hrefPrefix={hrefPrefix}
          formatLabel={formatLabel}
          hrefFor={hrefFor}
        />
      )}
      {footnote && (
        <p className="text-sm text-muted-foreground mt-3">{footnote}</p>
      )}
    </section>
  );
}

export default async function ReportsIndexPage() {
  const { weekSlugs, monthSlugs, yearSlugs, monthly, yearly, featured, remainingWeekly, itemList } =
    await loadReportsIndex();

  const breadcrumbItems = [{ label: "Reports", href: "/reports" }];

  return (
    <DashboardLayout>
      <JsonLd data={itemList} />
      <BreadcrumbListSchema items={breadcrumbs} />
      <LLMMeta
        title="ASX Short Selling Reports - Weekly & Monthly Analysis"
        description="Weekly and monthly reports on ASX short selling activity. See top movers, industry trends, and aggregate short interest from official ASIC data."
        keywords={[
          "ASX short selling reports",
          "weekly short interest report",
          "monthly short selling analysis",
          "ASIC short position reports",
        ]}
        dataSource="ASIC"
        dataFrequency="weekly"
      />

      <div className="space-y-8">
        <div className="mb-4">
          <Breadcrumbs items={breadcrumbItems} />
        </div>

        {/* Hero Section */}
        <section className="relative border-b border-border/40 pb-8">
          <p className={cn(eyebrow, "mb-2 font-medium")}>
            Reports
          </p>
          <h1 className={pageTitle}>
            ASX Short Selling Reports
          </h1>
          <p className="text-muted-foreground mt-2">
            Weekly and monthly analysis of ASX short selling activity, from
            official ASIC data.
          </p>
        </section>

        {/* Featured latest weekly report */}
        {featured && <FeaturedReportCard report={featured} />}

        <ReportSection
          title="Weekly Reports"
          reports={remainingWeekly}
          fallbackSlugs={weekSlugs}
          hrefPrefix="/reports/weekly"
          formatLabel={formatWeekSlug}
          hrefFor={weeklyReportPath}
          maxItems={12}
          footnote={
            remainingWeekly.length > 12 || weekSlugs.length > 12
              ? "Showing latest 12 weeks. Older reports available via direct URL."
              : undefined
          }
        />

        <ReportSection
          title="Year in Review"
          reports={yearly}
          fallbackSlugs={yearSlugs}
          hrefPrefix="/reports/yearly"
          formatLabel={(slug) => `${slug} Year in Review`}
          maxItems={6}
        />

        <ReportSection
          title="Monthly Reports"
          reports={monthly}
          fallbackSlugs={monthSlugs}
          hrefPrefix="/reports/monthly"
          formatLabel={formatMonthSlug}
          maxItems={12}
          footnote={
            monthly.length > 12 || monthSlugs.length > 12
              ? "Showing latest 12 months. Older reports available via direct URL."
              : undefined
          }
        />
      </div>
    </DashboardLayout>
  );
}
