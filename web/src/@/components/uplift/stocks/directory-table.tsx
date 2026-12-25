import type { ScreenerStock } from "~/gen/shorts/v1alpha1/screener_pb";
import { formatPrice } from "~/@/components/shorts/short-interest-table";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { formatMarketCap } from "~/app/stocks/format";
import { fixed } from "../format";
import { StockCell } from "../page/stock-cell";
import { Delta } from "../primitives";

/** The largest companies, with a link to each one's page. Rendered on the server. */
export function DirectoryTable({ stocks }: { stocks: readonly ScreenerStock[] }) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>
          The {stocks.length} largest listed companies by market cap. Short interest from ASIC data; its
          change is over 4 weeks. A dash means there is no figure.
        </caption>
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col" className="is-wide">
              Industry
            </th>
            <th scope="col" className="is-num">
              Market cap
            </th>
            <th scope="col" className="is-num is-wide">
              Price
            </th>
            <th scope="col" className="is-num">
              Short
            </th>
            <th scope="col" className="is-num is-wide">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {stocks.map((stock) => (
            <tr key={stock.stockCode}>
              <th scope="row">
                <StockCell code={stock.stockCode} name={stock.companyName || stock.stockCode} />
              </th>
              <td className="is-wide">{industryLabel(stock.industry) || "–"}</td>
              <td className="is-num">{formatMarketCap(stock.marketCap) || "–"}</td>
              <td className="is-num is-wide">
                {stock.latestPrice > 0 ? formatPrice(stock.latestPrice) : "–"}
              </td>
              <td className="is-num">{stock.shortPct > 0 ? `${fixed(stock.shortPct, 2)}%` : "–"}</td>
              <td className="is-num is-wide">
                {stock.shortPctChange4w ? <Delta value={stock.shortPctChange4w} /> : "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
