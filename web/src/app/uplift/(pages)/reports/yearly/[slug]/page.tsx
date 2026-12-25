import "~/styles/uplift/reading.css";
import { YearlyReportSchema, loadYearlyReport } from "~/app/reports/yearly/[slug]/report";
import { TextLink } from "~/@/components/uplift/primitives";
import { ReportNotice } from "~/@/components/uplift/reading/report-foot";
import { ReportPage } from "~/@/components/uplift/reading/report-page";
import { reportFigures } from "~/@/components/uplift/reading/report-parts";

/** `/reports/yearly/[slug]` in the uplift. The current one is app/reports/yearly/[slug]/page.tsx. */
export { generateMetadata } from "~/app/reports/yearly/[slug]/page";

// As app/reports/yearly/[slug]/page.tsx.
export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function YearlyReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const report = await loadYearlyReport(slug);
  const { enhanced, hasNarrative, displayTopStocks, marketStats } = report;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <YearlyReportSchema report={report} slug={slug} />
      <ReportPage
        crumbs={[{ label: "Reports", href: "/reports" }, { label: `${slug} year in review` }]}
        kicker={`Year in review · ${slug}`}
        title={hasNarrative ? enhanced.headline : `${slug} year in review`}
        lead={`ASX short selling, ${slug} annual review. Reporting period: calendar year ${slug}.`}
        byline={
          <p>
            By <b>Shorted AI Research</b> (AI-assisted narrative). Sourced from official ASIC short
            position reports (T+4 delay). <TextLink href="/methodology">Methodology</TextLink>.{" "}
            <TextLink href="/disclaimer#report-corrections">Corrections</TextLink>.{" "}
            <TextLink href="/disclaimer">Not financial advice</TextLink>.
          </p>
        }
        report={enhanced}
        stocks={displayTopStocks}
        codes={report.validCodes}
        figures={marketStats ? reportFigures({ stats: marketStats, stocks: 0 }) : []}
        words={{
          change: "year on year",
          analysis: "The year in short selling",
          top: `Most shorted at the end of ${slug}`,
          rose: {
            title: "Shorts rose most",
            sub: `Stocks with the largest increase in short interest across ${slug}.`,
          },
          fell: {
            title: "Shorts fell most",
            sub: `Stocks with the largest decrease in short interest across ${slug}.`,
          },
          movers: "The year’s biggest stories",
          outlook: `Looking ahead to ${Number(slug) + 1}`,
        }}
      >
        <p>
          <TextLink href="/reports">All reports</TextLink>
        </p>
        <ReportNotice links />
      </ReportPage>
    </main>
  );
}
