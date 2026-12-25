import { siteConfig } from "~/@/config/site";
import { WEEKLY_ARCHIVE_LIMIT } from "~/@/components/reports/week-navigation";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import { getReportsList, type ReportListEntry } from "~/app/actions/reports/getReportData";

/** The weekly reports by year, for both looks of `/reports/weekly`. */

function parseWeekSlug(slug: string): { year: number; week: number } | null {
  const match = slug.match(/^(\d{4})-W(\d{2})$/);
  if (!match?.[1] || !match[2]) return null;
  return { year: parseInt(match[1], 10), week: parseInt(match[2], 10) };
}

export function formatWeekTitle(slug: string): string {
  const parsed = parseWeekSlug(slug);
  if (!parsed) return slug;
  return `Week ${parsed.week}, ${parsed.year}`;
}

export async function loadWeeklyArchive() {
  // Same limit as the report page's neighbour fetch, so both share one
  // cached ListReports result. The backend caps at 100 (≈ two years of
  // weeks); anything older stays reachable by direct URL.
  const reports = await getReportsList("weekly", WEEKLY_ARCHIVE_LIMIT);

  // Group by year so the archive stays navigable as it grows.
  const byYear = new Map<number, ReportListEntry[]>();
  for (const report of reports) {
    const parsed = parseWeekSlug(report.slug);
    if (!parsed) continue;
    const bucket = byYear.get(parsed.year);
    if (bucket) bucket.push(report);
    else byYear.set(parsed.year, [report]);
  }
  const years = [...byYear.keys()].sort((a, b) => b - a);
  for (const year of years) {
    byYear
      .get(year)!
      .sort(
        (a, b) =>
          (parseWeekSlug(b.slug)?.week ?? 0) - (parseWeekSlug(a.slug)?.week ?? 0),
      );
  }

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Weekly ASX Short Selling Reports",
    description:
      "Archive of weekly reports on the 10 most shorted ASX stocks, from official ASIC short position data.",
    url: `${siteConfig.url}/reports/weekly`,
    isPartOf: {
      "@type": "WebSite",
      name: siteConfig.name,
      url: siteConfig.url,
    },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: reports.length,
      itemListElement: reports.slice(0, 100).map((report, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: `${siteConfig.url}${weeklyReportPath(report.slug)}`,
        name:
          report.headline ||
          `The 10 Most Shorted ASX Stocks — ${formatWeekTitle(report.slug)}`,
      })),
    },
  };

  return { reports, years, byYear, collectionSchema };
}
