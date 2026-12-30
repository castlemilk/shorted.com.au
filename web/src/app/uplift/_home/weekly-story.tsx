import Link from "next/link";
import { ButtonLink, Kicker } from "~/@/components/uplift/primitives";
import { formatCompanyName } from "~/@/lib/company-name";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import { isLinkableStockCode } from "~/@/lib/stock-code";
import { latestWeeklyReport } from "./home-data";

/** The newest weekly report, and the stock that rose most in it. */
export async function WeeklyStory() {
  const latest = await latestWeeklyReport().catch(() => null);
  if (!latest) return null;
  const { slug, report } = latest;
  const [, year, week] = /^(\d{4})-W(\d{2})$/.exec(slug) ?? [];
  const riser = report.risers.find(({ code }) => isLinkableStockCode(code));
  const name = riser ? formatCompanyName(riser.name, riser.code) || riser.code : "";
  const href = weeklyReportPath(slug);

  return (
    <section className="sh-section sh-story" aria-labelledby="weekly-report">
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
  );
}
