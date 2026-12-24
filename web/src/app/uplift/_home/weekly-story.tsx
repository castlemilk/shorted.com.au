import Link from "next/link";
import { ButtonLink, ChartCard, Kicker, TextLink } from "~/@/components/uplift/primitives";
import { PriceShortPanel } from "~/@/components/uplift/home/price-short-panel";
import { formatCompanyName } from "~/@/lib/company-name";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import { isLinkableStockCode } from "~/@/lib/stock-code";
import { latestWeeklyReport } from "./home-data";

/** The newest weekly report, beside the chart of the stock that rose most in it. */
export async function WeeklyStory() {
  const latest = await latestWeeklyReport().catch(() => null);
  if (!latest) return null;
  const { slug, report } = latest;
  const [, year, week] = /^(\d{4})-W(\d{2})$/.exec(slug) ?? [];
  const riser = report.risers.find(({ code }) => isLinkableStockCode(code));
  const name = riser ? formatCompanyName(riser.name, riser.code) || riser.code : "";
  const href = weeklyReportPath(slug);

  return (
    <div className={riser ? "sh-cols sh-cols--wide-right" : undefined}>
      <section className="sh-section" aria-labelledby="weekly-report">
        <Kicker>{week ? `Weekly report, week ${Number(week)} of ${year}` : "Weekly report"}</Kicker>
        <h2 id="weekly-report" className="sh-story-title">
          <Link href={href} prefetch={false}>
            {report.headline}
          </Link>
        </h2>
        {report.summary && <p className="sh-muted">{report.summary}</p>}
        {riser && (
          <p className="sh-muted">
            {name} rose most that week, from {riser.previousPct.toFixed(2)}% to{" "}
            {riser.currentPct.toFixed(2)}% short.
          </p>
        )}
        <div className="sh-actions">
          <ButtonLink href={href} variant="secondary" icon="report">
            Read the report
          </ButtonLink>
          <ButtonLink href="/reports" variant="ghost">
            All reports
          </ButtonLink>
        </div>
      </section>
      {riser && (
        <ChartCard
          id="weekly-chart"
          title={name}
          sub="Price, volume and short interest over three months."
          foot={
            <TextLink href={`/shorts/${riser.code}`}>
              Open {riser.code} for the full chart, ranges and indicators
            </TextLink>
          }
        >
          <PriceShortPanel code={riser.code} name={name} />
        </ChartCard>
      )}
    </div>
  );
}
