import { formatPrice } from "~/@/components/shorts/short-interest-table";
import { industryLabel } from "~/@/lib/industry-placeholder";
import type { ThemeRow } from "~/app/actions/getThemeData";
import { fixed } from "../format";
import { StockCell } from "../page/stock-cell";
import { Delta } from "../primitives";

/** No figure and no change read the same here: the screener sends 0 for both. */
function Change({ value, unit, of }: { value: number; unit: string; of?: "price" }) {
  if (!Number.isFinite(value) || value === 0) return <span className="sh-muted">–</span>;
  return <Delta value={value} unit={unit} decimals={1} of={of} />;
}

/** The screener's columns for a theme's stocks, as `ShortInterestTable` has them. */
export function ThemeStocks({ rows, caption }: { rows: readonly ThemeRow[]; caption: string }) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>{caption}. Change in short interest is over 4 weeks, in price over one month.</caption>
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col" className="is-wide">
              Industry
            </th>
            <th scope="col" className="is-num">
              Short
            </th>
            <th scope="col" className="is-num is-wide">
              Change
            </th>
            <th scope="col" className="is-num is-wide">
              Price
            </th>
            <th scope="col" className="is-num is-wide">
              Price, 1 month
            </th>
            <th scope="col" className="is-num">
              Days to cover
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.code}>
              <th scope="row">
                <StockCell code={row.code} name={row.name} />
              </th>
              <td className="is-wide">{industryLabel(row.industry) || "–"}</td>
              <td className="is-num">
                {fixed(row.shortPct, 2)}%
                <span className="sh-toplist-moved">
                  <Change value={row.shortPctChange4w} unit=" pp" />
                </span>
              </td>
              <td className="is-num is-wide">
                <Change value={row.shortPctChange4w} unit=" pp" />
              </td>
              <td className="is-num is-wide">{formatPrice(row.latestPrice)}</td>
              <td className="is-num is-wide">
                <Change value={row.priceChange1m} unit="%" of="price" />
              </td>
              <td className="is-num">{row.daysToCover > 0 ? fixed(row.daysToCover, 1) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
