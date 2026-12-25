import Link from "next/link";
import { Icon } from "../primitives";
import { StockLogo } from "../stock-logo";

/** A report as a row: when, what it says, and who was most shorted. */
export interface ReportRow {
  href: string;
  kind: "weekly" | "monthly" | "yearly";
  /** `Week 51, 2026` */
  period: string;
  title: string;
  /** The report's own headline, where the title is the series'. */
  text?: string;
  date?: string;
  codes: string[];
  most?: string;
  stocks?: number;
}

export function ReportRows({ label, rows }: { label: string; rows: readonly ReportRow[] }) {
  return (
    <ul className="sh-rows sh-rd-rows" aria-label={label}>
      {rows.map((row) => (
        <li key={row.href} className="sh-rows-item">
          <span className="sh-rows-lead sh-rows-lead--mark">
            <span className="sh-rd-when">{row.period}</span>
          </span>
          <span className="sh-rows-main">
            <Link className="sh-rows-title" href={row.href} prefetch={false}>
              {row.title}
            </Link>
            {row.text && <span className="sh-rd-row-text">{row.text}</span>}
            <span className="sh-rows-meta">
              {[
                row.date,
                row.most && `Most shorted: ${row.most}`,
                row.stocks && `${row.stocks} stocks shorted`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <span className="sh-rows-trail">
            {row.codes.length > 0 && (
              <span className="sh-lstack" aria-hidden>
                {row.codes.map((code) => (
                  <span key={code} className="sh-lstack-item">
                    <StockLogo code={code} size={24} />
                  </span>
                ))}
              </span>
            )}
            <Icon name="chevron-right" size={18} />
          </span>
        </li>
      ))}
    </ul>
  );
}
