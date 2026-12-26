import Link from "next/link";
import "~/styles/uplift/reading.css";
import type { ReportListEntry } from "~/app/actions/reports/getReportData";
import {
  formatPeriod,
  formatReportDate,
  loadReportsIndex,
  reportHref,
  stripCitationMarkers,
} from "~/app/reports/reports-index";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { ReportArchive } from "~/@/components/uplift/reading/report-list";
import { Stack } from "~/@/components/uplift/reading/report-parts";
import { siteConfig } from "~/@/config/site";
import { byDate, toBareRow, toReportRow } from "~/@/lib/uplift/reports";

/** `/reports` in the uplift. The current one is app/reports/page.tsx. */
export { metadata } from "~/app/reports/page";

// As app/reports/page.tsx.
export const revalidate = 21600;

/** How many of each kind the list holds, as the current page's sections. */
const SHOWN = { weekly: 12, monthly: 12, yearly: 6 };

export default async function ReportsPage() {
  const { featured, remainingWeekly, monthly, yearly, weekSlugs, monthSlugs, yearSlugs, itemList } =
    await loadReportsIndex();

  const kinds = [
    { kind: "weekly", reports: remainingWeekly, slugs: weekSlugs },
    { kind: "monthly", reports: monthly, slugs: monthSlugs },
    { kind: "yearly", reports: yearly, slugs: yearSlugs },
  ] as const;
  // A kind whose reports did not load still lists its periods, after the ones that did.
  const rows = [
    ...byDate(kinds.flatMap(({ kind, reports }) => reports.slice(0, SHOWN[kind]))).map((report) =>
      toReportRow(report),
    ),
    ...kinds.flatMap(({ kind, reports, slugs }) =>
      reports.length === 0 ? slugs.slice(0, SHOWN[kind]).map((slug) => toBareRow(kind, slug)) : [],
    ),
  ];
  const more = (count: number, slugs: number, what: string) =>
    count > 12 || slugs > 12
      ? `Showing latest 12 ${what}. Older reports available via direct URL.`
      : undefined;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <JsonLd data={itemList} />
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Reports", url: `${siteConfig.url}/reports` },
        ]}
      />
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

      <PageHead
        kicker="Reports"
        title="ASX short selling reports"
        lead="Weekly and monthly analysis of ASX short selling activity, from official ASIC data."
        art="reports"
        actions={
          <ButtonLink href="/reports/weekly" icon="list">
            Every weekly report
          </ButtonLink>
        }
      />

      {featured && <Latest report={featured} />}

      {rows.length > 0 && (
        <Section id="earlier" title={featured ? "Earlier reports" : "Reports"}>
          <ReportArchive
            rows={rows}
            notes={{
              all: (
                <>
                  The latest of each kind. <TextLink href="/reports/weekly">Every weekly report</TextLink>{" "}
                  is in the archive.
                </>
              ),
              weekly: more(remainingWeekly.length, weekSlugs.length, "weeks"),
              monthly: more(monthly.length, monthSlugs.length, "months"),
            }}
          />
        </Section>
      )}
    </main>
  );
}

function Latest({ report }: { report: ReportListEntry }) {
  const summary = stripCitationMarkers(report.summary);
  const date = formatReportDate(report.reportDate);
  const href = reportHref(report);
  const codes = report.topCodes.slice(0, 5);
  return (
    <section className="sh-card sh-card--lg sh-rd-feature" aria-labelledby="latest-report">
      <div>
        <p className="sh-rd-tags">
          <span className="sh-badge sh-badge--coral">Latest</span>
          <span className="sh-badge sh-badge--outline">Weekly</span>
          <span>
            {formatPeriod(report)}
            {date && `, ${date}`}
          </span>
        </p>
        <h2 id="latest-report">
          <Link href={href} prefetch={false}>
            {report.headline || `Weekly short selling report, ${formatPeriod(report)}`}
          </Link>
        </h2>
        {summary && <p className="sh-rd-clamp">{summary}</p>}
        <p className="sh-actions">
          <ButtonLink href={href} variant="primary" iconRight="arrow-right">
            Read the report
          </ButtonLink>
        </p>
      </div>
      <dl className="sh-rd-feature-figs">
        {report.maxShortCode && report.maxShortPct > 0 && (
          <div>
            <dt>Most shorted, {report.maxShortCode}</dt>
            <dd className="sh-num">{report.maxShortPct.toFixed(1)}%</dd>
          </div>
        )}
        {report.totalStocksShorted > 0 && (
          <div>
            <dt>Stocks shorted</dt>
            <dd className="sh-num">{report.totalStocksShorted}</dd>
          </div>
        )}
        {codes.length > 0 && (
          <div>
            <dt>{codes.slice(0, 3).join(", ")}</dt>
            <dd>
              <Stack codes={codes} />
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
