import {
  financialFigures,
  type ReportFinancials,
} from "~/@/lib/reports/financial-figures";
import { StockCell } from "../page/stock-cell";
import { Section } from "../primitives";

/** The last results of the most shorted companies, where their reports have been read. */
export function FinancialSnapshot({
  stocks,
  highlights,
}: {
  stocks: readonly { code: string; name: string }[];
  highlights: ReportFinancials;
}) {
  const rows = stocks.flatMap(({ code, name }) => {
    const found = financialFigures(highlights[code]);
    return found ? [{ code, name, ...found }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <Section
      id="financials"
      title="Financial snapshot"
      sub="Key financial metrics from recent company reports for the most shorted stocks."
    >
      <ul className="sh-rows sh-rd-rows" aria-label="Company results">
        {rows.map((row) => (
          <li key={row.code} className="sh-rows-item">
            <span className="sh-rows-main">
              <StockCell code={row.code} name={row.name} />
              <span className="sh-rows-meta">
                {row.title} ({row.date})
              </span>
            </span>
            <dl className="sh-rd-metrics">
              {row.figures.map(({ label, value, period }, index) => (
                <div key={`${label}-${index}`}>
                  <dt>{label}</dt>
                  <dd>
                    {value}
                    {period && ` (${period})`}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </Section>
  );
}
