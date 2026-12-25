import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import {
  getAvailableMonthSlugs,
  getAvailableWeekSlugs,
  getAvailableYearSlugs,
  getReportsList,
  type ReportListEntry,
} from "~/app/actions/reports/getReportData";

/** What `/reports` lists and how a report is named, for both looks of the page. */

export function formatWeekSlug(slug: string): string {
  const match = slug.match(/^(\d{4})-W(\d{2})$/);
  if (!match?.[1] || !match[2]) return slug;
  return `Week ${parseInt(match[2])}, ${match[1]}`;
}

export function formatMonthSlug(slug: string): string {
  const date = new Date(`${slug}-01T00:00:00`);
  return date.toLocaleDateString("en-AU", { month: "long", year: "numeric" });
}

export function formatPeriod(report: ReportListEntry): string {
  if (report.reportType === "weekly") return formatWeekSlug(report.slug);
  if (report.reportType === "monthly") return formatMonthSlug(report.slug);
  return `${report.slug} Year in Review`;
}

export function reportHref(report: ReportListEntry): string {
  // Weekly reports link to their canonical query-matching path
  // ("10-most-shorted-asx-stocks-week-N-YYYY"); the ISO form 301s there.
  if (report.reportType === "weekly") return weeklyReportPath(report.slug);
  return `/reports/${report.reportType}/${report.slug}`;
}

export function formatReportDate(dateStr: string): string | null {
  if (!dateStr) return null;
  const date = new Date(dateStr + "T00:00:00");
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// Citation markers ([ref-N]/[report-N]) from the grounding pipeline must not
// leak into archive cards.
export function stripCitationMarkers(text: string): string {
  return text
    .replace(/\[(?:ref|report)-\d+\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function loadReportsIndex() {
  const [reports, weekSlugs, monthSlugs, yearSlugs] = await Promise.all([
    getReportsList("", 60),
    getAvailableWeekSlugs(),
    getAvailableMonthSlugs(),
    getAvailableYearSlugs(),
  ]);

  const weekly = reports.filter((r) => r.reportType === "weekly");
  const monthly = reports.filter((r) => r.reportType === "monthly");
  const yearly = reports.filter((r) => r.reportType === "yearly");

  const featured = weekly[0];
  const remainingWeekly = featured ? weekly.slice(1) : weekly;

  // ItemList + CollectionPage schema — gives Google the full inventory
  // of report URLs so the report archive is indexable as a series.
  // Built from the real published-report list when available; falls back
  // to date-derived slugs when the archive RPC is unavailable.
  const itemListElement =
    reports.length > 0
      ? reports.slice(0, 40).map((report, i) => ({
          "@type": "ListItem",
          position: i + 1,
          url: `https://shorted.com.au${reportHref(report)}`,
          name:
            report.headline ||
            `${report.reportType.charAt(0).toUpperCase()}${report.reportType.slice(1)} Short Selling Report ${report.slug}`,
        }))
      : [
          ...weekSlugs.slice(0, 20).map((slug, i) => ({
            "@type": "ListItem",
            position: i + 1,
            // Canonical path — the ISO form 301s.
            url: `https://shorted.com.au${weeklyReportPath(slug)}`,
            name: `Weekly Short Selling Report ${slug}`,
          })),
          ...monthSlugs.slice(0, 12).map((slug, i) => ({
            "@type": "ListItem",
            position: 100 + i,
            url: `https://shorted.com.au/reports/monthly/${slug}`,
            name: `Monthly Short Selling Report ${slug}`,
          })),
          ...yearSlugs.slice(0, 10).map((slug, i) => ({
            "@type": "ListItem",
            position: 200 + i,
            url: `https://shorted.com.au/reports/yearly/${slug}`,
            name: `Annual Short Selling Report ${slug}`,
          })),
        ];

  const itemList = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "ASX Short Selling Reports",
    description:
      "Archive of weekly, monthly, and yearly ASX short selling reports with LLM-narrated analysis.",
    url: "https://shorted.com.au/reports",
    isPartOf: {
      "@type": "WebSite",
      name: "Shorted",
      url: "https://shorted.com.au",
    },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems:
        reports.length > 0
          ? reports.length
          : weekSlugs.length + monthSlugs.length + yearSlugs.length,
      itemListElement,
    },
  };

  return { weekSlugs, monthSlugs, yearSlugs, monthly, yearly, featured, remainingWeekly, itemList };
}
