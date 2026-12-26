import "~/styles/uplift/reading.css";
import { stripCitationMarkers } from "~/app/reports/reports-index";
import { formatWeekTitle, loadWeeklyArchive } from "~/app/reports/weekly/weekly-archive";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { ReportRows } from "~/@/components/uplift/reading/report-rows";
import { siteConfig } from "~/@/config/site";
import { toReportRow } from "~/@/lib/uplift/reports";

/** `/reports/weekly` in the uplift: every weekly report. The current one is app/reports/weekly/page.tsx. */
export { metadata } from "~/app/reports/weekly/page";

// As app/reports/weekly/page.tsx.
export const revalidate = 21600;

export default async function WeeklyReportsPage() {
  const { reports, years, byYear, collectionSchema } = await loadWeeklyArchive();

  return (
    <main id="content" className="sh-page sh-page--flat">
      <JsonLd data={collectionSchema} />
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Reports", url: `${siteConfig.url}/reports` },
          { name: "Weekly Reports", url: `${siteConfig.url}/reports/weekly` },
        ]}
      />
      <PageHead
        crumbs={[{ label: "Reports", href: "/reports" }, { label: "Weekly" }]}
        kicker="Weekly series"
        title="The 10 most shorted ASX stocks, weekly reports"
        lead="Every week we rank the 10 most shorted stocks on the ASX from official ASIC short position data, alongside the biggest risers and fallers in short interest and how positioning shifted by industry. The full archive is below."
        actions={
          <ButtonLink href="/top" icon="list">
            Today’s ranking
          </ButtonLink>
        }
      />
      <p className="sh-rd-note">
        Prefer the live rankings? <TextLink href="/top">Most shorted ASX stocks</TextLink> updates
        daily. Monthly and annual reviews are on the <TextLink href="/reports">reports index</TextLink>.
      </p>

      {reports.length === 0 ? (
        <p>
          The weekly report archive is temporarily unavailable. Browse the{" "}
          <TextLink href="/reports">reports index</TextLink> instead.
        </p>
      ) : (
        years.map((year) => (
          <Section key={year} id={`year-${year}`} title={String(year)}>
            <ReportRows
              label={`Weekly reports of ${year}`}
              rows={byYear.get(year)!.map((report) => ({
                // The phrasing people search for, dated.
                ...toReportRow(
                  report,
                  `The 10 most shorted ASX stocks, ${formatWeekTitle(report.slug)}`,
                ),
                text: report.headline || stripCitationMarkers(report.summary ?? ""),
              }))}
            />
          </Section>
        ))
      )}

      <p className="sh-rd-note">
        Data sourced from ASIC short position reports (T+4 delayed). For informational purposes only;
        not financial advice. See our <TextLink href="/methodology">methodology</TextLink>.
      </p>
    </main>
  );
}
