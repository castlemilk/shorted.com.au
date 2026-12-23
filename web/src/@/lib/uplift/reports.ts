import {
  formatPeriod,
  formatReportDate,
  reportHref,
} from "~/app/reports/reports-index";
import type { ReportListEntry } from "~/app/actions/reports/getReportData";
import type { ReportRow } from "~/@/components/uplift/reading/report-rows";

const LOGOS = 4;

const kindOf = (type: string): ReportRow["kind"] =>
  type === "monthly" || type === "yearly" ? type : "weekly";

export function toReportRow(report: ReportListEntry, title?: string): ReportRow {
  return {
    href: reportHref(report),
    kind: kindOf(report.reportType),
    period: formatPeriod(report),
    title: title ?? (report.headline || `${formatPeriod(report)} short selling report`),
    date: formatReportDate(report.reportDate) ?? undefined,
    codes: report.topCodes.slice(0, LOGOS),
    most:
      report.maxShortCode && report.maxShortPct > 0
        ? `${report.maxShortCode} ${report.maxShortPct.toFixed(1)}%`
        : undefined,
    stocks: report.totalStocksShorted > 0 ? report.totalStocksShorted : undefined,
  };
}

/** A row for a period known only by its name, where the list of reports did not load. */
export function toBareRow(kind: ReportRow["kind"], slug: string): ReportRow {
  const report = { reportType: kind, slug } as ReportListEntry;
  const period = formatPeriod(report);
  return {
    href: reportHref(report),
    kind,
    period,
    title: `${period} short selling report`,
    codes: [],
  };
}

/** Newest first. A report with no date keeps its place in its own list, after those that have one. */
export function byDate(reports: readonly ReportListEntry[]): ReportListEntry[] {
  return [...reports].sort((a, b) => b.reportDate.localeCompare(a.reportDate));
}
