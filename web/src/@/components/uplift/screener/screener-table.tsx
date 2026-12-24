"use client";

import type { ReactNode } from "react";
import { ScreenerSortField, type ScreenerStock } from "~/gen/shorts/v1alpha1/screener_pb";
import { formatCompanyName } from "~/@/lib/company-name";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { formatDollars, formatMarketCap } from "~/app/screener/screener-filters";
import { cx, fixed, signed } from "../format";
import { SortHeader, type Sort } from "../page/sort-header";
import { StockCell } from "../page/stock-cell";
import { Delta, SectorIcon } from "../primitives";

/** The headings that sort, by the server's own names for them. */
export const SORT_FIELDS = {
  short: ScreenerSortField.SHORT_PCT,
  cover: ScreenerSortField.DAYS_TO_COVER,
  change: ScreenerSortField.SHORT_PCT_CHANGE,
  price: ScreenerSortField.PRICE_CHANGE_1M,
  cap: ScreenerSortField.MARKET_CAP,
  pe: ScreenerSortField.PE_RATIO,
  yield: ScreenerSortField.DIVIDEND_YIELD,
  directors: ScreenerSortField.NET_DIRECTOR_BUY,
  news: ScreenerSortField.NEWS_SENTIMENT,
} as const;
export type SortKey = keyof typeof SORT_FIELDS;

const HEADINGS: readonly [SortKey, string][] = [
  ["short", "Short %"],
  ["cover", "Days to cover"],
  ["change", "4-week change"],
  ["price", "Price, 1 month"],
  ["cap", "Market cap"],
  ["pe", "P/E"],
  ["yield", "Yield"],
  ["directors", "Director buys"],
  ["news", "Sentiment"],
];

export function ScreenerTable({
  stocks,
  sort,
  busy,
  onSort,
}: {
  stocks: readonly ScreenerStock[];
  sort: Sort<SortKey>;
  busy: boolean;
  onSort: (sort: Sort<SortKey>) => void;
}) {
  return (
    <div className={cx("sh-table-wrap", busy && "is-stale")} aria-busy={busy}>
      <table className="sh-table sh-scr-table">
        <caption>
          Short interest from official ASIC reports, four trading days after each trade. Days to cover
          is the short position divided by the average day’s volume over 20 days: amber from 5, red from
          10. A dash means there is no figure.
        </caption>
        <thead>
          <tr>
            <th scope="col">Stock</th>
            {HEADINGS.map(([name, label]) => (
              <SortHeader key={name} name={name} label={label} sort={sort} onSort={onSort} num />
            ))}
            <th scope="col">Industry</th>
          </tr>
        </thead>
        <tbody>
          {stocks.map((stock) => (
            <Row key={stock.stockCode} stock={stock} />
          ))}
        </tbody>
      </table>
      {stocks.length === 0 && (
        <p className="sh-table-none">
          {busy ? "Searching." : "No stocks match your filters. Try widening one of them."}
        </p>
      )}
    </div>
  );
}

function Row({ stock }: { stock: ScreenerStock }) {
  const industry = industryLabel(stock.industry);
  const name = formatCompanyName(stock.companyName, stock.stockCode) || stock.companyName;
  const { daysToCover: days, netDirectorBuyValue: bought, avgSentiment: tone } = stock;
  return (
    <tr>
      <th scope="row">
        <StockCell code={stock.stockCode} name={name} />
      </th>
      <td className="is-num">{fixed(stock.shortPct, 2)}%</td>
      <td
        className={cx("is-num", days >= 10 ? "sh-scr-days--long" : days >= 5 && "sh-scr-days--some")}
        title={`${fixed(days)} days, on an average of ${stock.avgVolume20d.toLocaleString("en-AU")} shares a day`}
      >
        {days > 0 ? fixed(days) : "–"}
      </td>
      <td className="is-num">
        <Delta value={stock.shortPctChange4w} />
      </td>
      <td className="is-num">
        <Delta value={stock.priceChange1m} unit="%" of="price" />
      </td>
      <td className="is-num">{stock.marketCap > 0 ? `$${formatMarketCap(stock.marketCap)}` : "–"}</td>
      <td className="is-num">{stock.peRatio > 0 ? fixed(stock.peRatio) : "–"}</td>
      <td className="is-num">{stock.dividendYield > 0 ? `${fixed(stock.dividendYield, 2)}%` : "–"}</td>
      <td className="is-num">
        {bought === 0 ? "–" : <Tone good={bought > 0}>{formatDollars(bought).replace("-", "−")}</Tone>}
      </td>
      <td className="is-num">
        {stock.newsCount30d <= 0 ? (
          "–"
        ) : Math.abs(tone) > 0.2 ? (
          <Tone good={tone > 0}>{signed(tone, 2)}</Tone>
        ) : (
          signed(tone, 2)
        )}
      </td>
      <td>
        {industry ? (
          <span className="sh-iconcell sh-scr-industry">
            <SectorIcon industry={industry} size={20} />
            <span>{industry}</span>
          </span>
        ) : (
          "–"
        )}
      </td>
    </tr>
  );
}

/** A figure that is good or bad news for the price. The arrow says it without the colour. */
function Tone({ good, children }: { good: boolean; children: ReactNode }) {
  return (
    <span className={cx("sh-delta", good ? "sh-delta--bull" : "sh-delta--bear")}>
      <span aria-hidden className="sh-delta-glyph">
        {good ? "▲" : "▼"}
      </span>
      <span className="sh-num">{children}</span>
    </span>
  );
}
