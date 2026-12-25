import Link from "next/link";
import { formatWeekLabel, weekNeighbours } from "~/@/components/reports/week-navigation";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import { shortDate } from "../format";
import { Icon, Section, TextLink } from "../primitives";

/** The days of ASIC data in a report, each with its own page. */
export function DaySnapshots({ dates }: { dates: readonly string[] }) {
  if (dates.length === 0) return null;
  return (
    <Section id="days" title="Day by day" sub="Every position ASIC published on each day of the report.">
      <ul className="sh-rd-pills">
        {dates.map((date) => (
          <li key={date}>
            <Link href={`/market/${date}`} prefetch={false} className="sh-rd-pill">
              <time dateTime={date}>{shortDate(date, true)}</time>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** The weeks either side, where they were published. */
export function WeekLinks({ slug, published }: { slug: string; published: string[] }) {
  const { prevSlug, nextSlug } = weekNeighbours(slug, published) ?? {};
  if (!prevSlug && !nextSlug) return null;
  return (
    <nav className="sh-rd-nav" aria-label="Weekly report navigation">
      {prevSlug && (
        <Link href={weeklyReportPath(prevSlug)} rel="prev" prefetch={false} className="sh-card">
          <span>
            <Icon name="arrow-left" size={16} /> The week before
          </span>
          <span>The 10 most shorted ASX stocks, {formatWeekLabel(prevSlug)}</span>
        </Link>
      )}
      {nextSlug && (
        <Link
          href={weeklyReportPath(nextSlug)}
          rel="next"
          prefetch={false}
          className="sh-card is-next"
        >
          <span>
            The week after <Icon name="arrow-right" size={16} />
          </span>
          <span>The 10 most shorted ASX stocks, {formatWeekLabel(nextSlug)}</span>
        </Link>
      )}
    </nav>
  );
}

/** What the figures are and are not. The wording is the current page's. */
export function ReportNotice({ links = false }: { links?: boolean }) {
  return (
    <p className="sh-rd-note">
      Data sourced from ASIC short position reports (T+4 delayed). This report is for informational
      purposes only and does not constitute financial advice. Short selling data may not reflect
      real-time market conditions.
      {links && (
        <>
          {" "}
          <TextLink href="/methodology">Methodology</TextLink>.{" "}
          <TextLink href="/disclaimer#report-corrections">Report a correction</TextLink>.
        </>
      )}
    </p>
  );
}
