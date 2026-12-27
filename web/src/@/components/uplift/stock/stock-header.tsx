import type { StockHeaderProps } from "~/@/components/company/stock-header";
import { cleanCompanyName } from "~/@/lib/company-name";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { formatAsOfDate } from "~/@/lib/stocks/as-of-date";
import { comparisonNote } from "~/@/lib/stocks/short-comparison";
import { shortPercentFigure } from "~/@/lib/stocks/short-percent";
import { formatNumber } from "~/@/lib/utils";
import { fixed } from "../format";
import { FigureStrip, type Figure } from "../figure-strip";
import { Delta } from "../primitives";
import { StockLogo } from "../stock-logo";
import { StockActions } from "./stock-actions";
import { StockTrail } from "./stock-trail";
import { lastClose } from "~/@/lib/stocks/last-close";

/** The alert opens a point above the stock's level, as the current header sets it. */
function alertHref(code: string, pct: number | undefined): string {
  const threshold = pct !== undefined && pct > 0 ? Math.min(95, Math.ceil(pct + 1)) : 5;
  return `/alerts?stock=${encodeURIComponent(code)}&threshold=${threshold}`;
}

/**
 * Who the company is and what its short position is, above every tab. The figures and the
 * rules on when each may be stated are the current header's (`company/stock-header.tsx`): an
 * unknown count is left out, and a change is withheld when two dates cannot be compared.
 */
export function UpliftStockHeader({
  stockCode,
  stock,
  change30d,
  withheld30d,
  asOf,
  observation,
}: StockHeaderProps) {
  const name = cleanCompanyName(stock.name || stockCode, stockCode);
  const industry = industryLabel(stock.industry);
  const pct =
    observation?.pct ?? (stock.percentageShorted > 0 ? stock.percentageShorted : undefined);
  const figures: Figure[] = [
    {
      label: "Short interest",
      value: shortPercentFigure(pct) ?? (pct === 0 ? "0.00%" : "Unavailable"),
      sub:
        change30d !== null && Number.isFinite(change30d) ? (
          <>
            <Delta value={change30d} /> <span>30 days</span>
          </>
        ) : withheld30d ? (
          comparisonNote(withheld30d, "30-day")
        ) : undefined,
    },
  ];
  if (stock.daysToCover > 0) {
    figures.push({
      label: "Days to cover",
      value: fixed(stock.daysToCover, 1),
      sub: "Short shares over average daily volume",
    });
  }
  const issue = observation?.totalProductInIssue;
  if (observation?.reportedShortPositions !== undefined) {
    figures.push({
      label: "Shares short",
      value: formatNumber(observation.reportedShortPositions),
      sub: issue === undefined ? undefined : `Of ${formatNumber(issue, 1)} on issue`,
    });
  } else if (issue !== undefined) {
    figures.push({ label: "Shares on issue", value: formatNumber(issue, 3) });
  }
  if (stock.marketCap > 0) {
    figures.push({ label: "Market cap", value: `$${formatNumber(stock.marketCap, 2)}`, sub: "AUD" });
  }
  const close = lastClose(stock);

  return (
    <header className="sh-stockhead" aria-labelledby="stock-header-name">
      <StockTrail stockCode={stockCode} />
      <div className="sh-stockhead-row">
        <StockLogo code={stockCode} size={56} />
        <div className="sh-stockhead-name">
          <p className="sh-stockhead-meta">
            <span className="sh-num">{stockCode}</span>
            {industry && <span className="sh-badge sh-badge--outline">{industry}</span>}
          </p>
          {/* h2: each tab's own h1 is its summary for readers and crawlers. */}
          <h2 id="stock-header-name" title={name}>
            {name}
          </h2>
          <p className="sh-stockhead-note">
            {close !== null && (
              <span>
                Last close{" "}
                <b className="sh-num">
                  ${close.toFixed(close < 2 ? 3 : 2)}
                </b>
              </span>
            )}
            {asOf && <span>Short positions as of {formatAsOfDate(asOf)}</span>}
          </p>
        </div>
        <StockActions code={stockCode} name={name} alertHref={alertHref(stockCode, pct)} />
      </div>
      <FigureStrip label={`${stockCode} short position`} items={figures} />
    </header>
  );
}
