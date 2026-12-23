import "~/styles/uplift/reading.css";
import { MonthlyReportSchema, loadMonthlyReport } from "~/app/reports/monthly/[slug]/report";
import { TextLink } from "~/@/components/uplift/primitives";
import { DaySnapshots, ReportNotice } from "~/@/components/uplift/reading/report-foot";
import { ReportPage } from "~/@/components/uplift/reading/report-page";
import { reportFigures } from "~/@/components/uplift/reading/report-parts";

/** `/reports/monthly/[slug]` in the uplift. The current one is app/reports/monthly/[slug]/page.tsx. */
export { generateMetadata } from "~/app/reports/monthly/[slug]/page";

// As app/reports/monthly/[slug]/page.tsx: a correction or a new report expires it.
export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function MonthlyReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const report = await loadMonthlyReport((await params).slug);
  const { data, enhanced, monthTitle, hasNarrative, displayTopStocks } = report;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <MonthlyReportSchema report={report} />
      <ReportPage
        crumbs={[{ label: "Reports", href: "/reports" }, { label: monthTitle }]}
        kicker={`Monthly report · ${monthTitle}`}
        title={hasNarrative && enhanced ? enhanced.headline : "Monthly short selling report"}
        lead={`Reporting period: ${monthTitle} (${data.dates.length} trading days)`}
        byline={
          <p>
            By <b>Shorted AI Research</b> (AI-assisted narrative). Sourced from official ASIC short
            position reports (T+4 delay). <TextLink href="/methodology">Methodology</TextLink>.{" "}
            <TextLink href="/disclaimer#report-corrections">Corrections</TextLink>.{" "}
            <TextLink href="/disclaimer">Not financial advice</TextLink>.
          </p>
        }
        report={enhanced}
        stocks={displayTopStocks.slice(0, 20)}
        codes={report.validCodes}
        figures={reportFigures({
          stats: report.marketStats,
          stocks: data.totalStocksShorted,
          top: report.topStock,
          days: data.dates.length,
        })}
        words={{
          change: "month on month",
          analysis: "This month’s analysis",
          top: "Most shorted this month",
          rose: {
            title: "Shorts rose most",
            sub: "Stocks with the largest increase in short interest this month.",
          },
          fell: {
            title: "Shorts fell most",
            sub: "Stocks with the largest decrease in short interest this month.",
          },
          movers: "What moved, and why",
          outlook: "What to watch next",
        }}
        snapshots={<DaySnapshots dates={data.dates} />}
      >
        <p>
          <TextLink href="/reports">All reports</TextLink>
        </p>
        <ReportNotice links />
      </ReportPage>
    </main>
  );
}
