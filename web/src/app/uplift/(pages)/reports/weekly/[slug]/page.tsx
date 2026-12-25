import "~/styles/uplift/reading.css";
import {
  WeeklyReportSchema,
  formatDate,
  loadWeeklyReport,
} from "~/app/reports/weekly/[slug]/report";
import { FinancialSnapshot } from "~/@/components/uplift/reading/financial-snapshot";
import { DaySnapshots, ReportNotice, WeekLinks } from "~/@/components/uplift/reading/report-foot";
import { ReportPage } from "~/@/components/uplift/reading/report-page";
import { reportFigures } from "~/@/components/uplift/reading/report-parts";
import { TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { UNIT_CORRECTION_WEEK } from "~/@/lib/reports/weekly-corrections";
import { ASIC_REPORTS_URL } from "~/@/lib/seo/asic-source";

/** `/reports/weekly/[slug]` in the uplift. The current one is app/reports/weekly/[slug]/page.tsx. */
export { generateMetadata } from "~/app/reports/weekly/[slug]/page";

// As app/reports/weekly/[slug]/page.tsx: a correction or a new report expires it.
export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function WeeklyReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const report = await loadWeeklyReport((await params).slug);
  const { slug, data, enhanced, weekTitle, hasNarrative, displayTopStocks } = report;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <WeeklyReportSchema report={report} />
      <ReportPage
        crumbs={[
          { label: "Reports", href: "/reports" },
          { label: "Weekly", href: "/reports/weekly" },
          { label: weekTitle },
        ]}
        kicker={`The 10 most shorted ASX stocks · ${weekTitle}`}
        title={hasNarrative && enhanced ? enhanced.headline : "Weekly short selling report"}
        lead={
          <>
            Reporting period: <time dateTime={data.startDate}>{formatDate(data.startDate)}</time> to{" "}
            <time dateTime={data.endDate}>{formatDate(data.endDate)}</time>
          </>
        }
        byline={
          <>
            <p>
              By <b>Shorted AI Research</b> (AI-assisted narrative). Source:{" "}
              <a href={ASIC_REPORTS_URL}>ASIC short position reports</a> (T+4 delay).{" "}
              <a
                href={`mailto:${siteConfig.contact.email}?subject=Correction%20${encodeURIComponent(slug)}`}
              >
                Report an error
              </a>
              . <TextLink href="/methodology">Methodology</TextLink>.{" "}
              <TextLink href="/disclaimer#report-corrections">Corrections</TextLink>.{" "}
              <TextLink href="/disclaimer">Not financial advice</TextLink>.
            </p>
            {hasNarrative && slug === UNIT_CORRECTION_WEEK && (
              <p>
                Correction, <time dateTime="2026-12-12">12 December 2026</time>. The fall in PLS short
                interest from 19.41% to 11.38% was 8.03 percentage points (pp). Share price returns
                remain in percent.
              </p>
            )}
          </>
        }
        report={enhanced}
        stocks={displayTopStocks.slice(0, 20)}
        codes={report.topCodes}
        figures={reportFigures({
          stats: report.marketStats,
          stocks: data.totalStocksShorted,
          top: report.topStock,
          days: data.dates.length,
        })}
        words={{
          change: "week on week",
          analysis: "This week’s analysis",
          top: "Most shorted this week",
          rose: {
            title: "Shorts rose most",
            sub: "Stocks with the largest increase in short interest this week.",
          },
          fell: {
            title: "Shorts fell most",
            sub: "Stocks with the largest decrease in short interest this week.",
          },
          movers: "What moved, and why",
          outlook: "What to watch next",
        }}
        financials={
          <FinancialSnapshot
            stocks={displayTopStocks.slice(0, 10)}
            highlights={report.financialHighlights}
          />
        }
        snapshots={<DaySnapshots dates={data.dates} />}
      >
        <p className="sh-prose">
          <span>
            Track the live rankings on the{" "}
            <TextLink href="/top">most shorted ASX stocks</TextLink> page, watch{" "}
            <TextLink href="/battlegrounds">short squeeze candidates</TextLink>, or see market-wide
            totals in the <TextLink href="/statistics">ASX short selling statistics</TextLink>.
          </span>
        </p>
        <WeekLinks slug={slug} published={report.weeklySlugs} />
        <p>
          <TextLink href="/reports/weekly">All weekly reports</TextLink>
        </p>
        <ReportNotice />
      </ReportPage>
    </main>
  );
}
