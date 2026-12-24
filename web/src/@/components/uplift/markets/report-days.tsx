import Link from "next/link";
import { byMonth } from "~/@/lib/uplift/markets";
import { cx } from "../format";

const said = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-AU", { ...options, timeZone: "UTC" });

/** Every day with a report, newest first, under its month. */
export function ReportDays({ dates }: { dates: string[] }) {
  return (
    <div className="sh-card sh-mk-months">
      {byMonth(dates).map(({ month, dates: days }) => (
        <div key={month} className="sh-mk-month">
          <h3>{said(`${month}-01`, { month: "long", year: "numeric" })}</h3>
          <ul className="sh-mk-days">
            {days.map((date) => (
              <li key={date}>
                <Link
                  href={`/market/${date}`}
                  prefetch={false}
                  className={cx(date === dates[0] && "is-newest")}
                  aria-label={`${said(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}${date === dates[0] ? ", the latest report" : ""}`}
                >
                  <span>{said(date, { weekday: "short" })}</span>
                  {Number(date.slice(8))}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
