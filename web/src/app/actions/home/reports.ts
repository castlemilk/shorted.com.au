import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { unstable_cache } from "next/cache";
import { ReportsService } from "~/gen/shorts/v1alpha1/reports_pb";
import { correctWeeklyUnits } from "~/@/lib/reports/weekly-corrections";
import type { ReportListInput } from "~/@/lib/home/report";
import { SERVER_SHORTS_API_URL, serverFetchOutsideNextCache } from "../config";

/** The home page's window (app/page.tsx). */
export const HOME_REPORTS_REVALIDATE_SECONDS = 86400;
/** The tag a report publish expires (api/revalidate adds it to every report-<slug>). */
export const HOME_REPORTS_TAG = "reports-index";
/** Rows asked for per type: a published row without a headline is skipped, so ask for a few. */
const ROWS_PER_TYPE = 3;
const REPORTS_TIMEOUT_MS = 4000;

export interface HomeReportsList {
  weekly: ReportListInput | null;
  monthly: ReportListInput | null;
}

function reportsClient() {
  return createClient(
    ReportsService,
    createConnectTransport({
      fetch: serverFetchOutsideNextCache,
      baseUrl: SERVER_SHORTS_API_URL,
    }),
  );
}

async function newestPublished(type: "weekly" | "monthly"): Promise<ReportListInput | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REPORTS_TIMEOUT_MS);
  try {
    const response = await reportsClient().listReports(
      { reportType: type, limit: ROWS_PER_TYPE },
      { signal: controller.signal, timeoutMs: REPORTS_TIMEOUT_MS },
    );
    // A published row whose narrative never landed has no headline: skip it,
    // as the reports index does (getReportData.ts fetchReportsList).
    const row = (response.reports ?? []).find(
      (report) => (report.headline ?? "").trim().length > 0 && report.slug,
    );
    if (!row) return null;
    return {
      slug: row.slug,
      headline: correctWeeklyUnits(row.slug, row.headline),
      summary: correctWeeklyUnits(row.slug, row.summary ?? ""),
      reportDate: row.reportDate,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The newest published weekly and monthly report, held for the home page's
 * window under the `reports-index` tag (a report publish expires it). A failed
 * call, or an answer with neither report, throws inside the cache so it is
 * never held; this function then answers null and the page leaves the reports
 * out for this render.
 */
export async function getHomeReportsList(): Promise<HomeReportsList | null> {
  try {
    return await unstable_cache(
      async () => {
        const [weekly, monthly] = await Promise.all([
          newestPublished("weekly"),
          newestPublished("monthly"),
        ]);
        if (!weekly && !monthly) throw new Error("ListReports answered no published report");
        return { weekly, monthly };
      },
      ["home-reports-list", "v1"],
      { revalidate: HOME_REPORTS_REVALIDATE_SECONDS, tags: [HOME_REPORTS_TAG] },
    )();
  } catch (err) {
    console.warn("[home] reports list unavailable:", err);
    return null;
  }
}
