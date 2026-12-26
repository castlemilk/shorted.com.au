import type { ShortMover, ShortedStockDollar } from "~/app/actions/getShortStatistics";
import { formatAudShort } from "~/app/statistics/format";
import { fixed } from "../format";
import { StockCell } from "../page/stock-cell";
import { Delta } from "../primitives";

/** Positions by what they are worth. */
export function DollarTable({
  rows,
  caption,
}: {
  rows: readonly ShortedStockDollar[];
  caption: string;
}) {
  if (rows.length === 0) {
    return <p className="sh-muted">These positions are not in the latest report.</p>;
  }
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col" className="is-num">
              Short
            </th>
            <th scope="col" className="is-num">
              Sold short
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ code, name, shortPct, dollarsShorted }) => (
            <tr key={code}>
              <th scope="row">
                <StockCell code={code} name={name} />
              </th>
              <td className="is-num">{fixed(shortPct, 2)}%</td>
              <td className="is-num">{formatAudShort(dollarsShorted)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The stocks whose short interest moved furthest. */
export function MoverTable({ title, rows }: { title: string; rows: readonly ShortMover[] }) {
  return (
    <div className="sh-t2-titled">
      <h3>{title}</h3>
      <div className="sh-table-wrap">
        <table className="sh-table">
          <caption>Change in short interest is over 4 weeks.</caption>
          <thead>
            <tr>
              <th scope="col">Stock</th>
              <th scope="col" className="is-num">
                Short
              </th>
              <th scope="col" className="is-num">
                Change
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ code, name, shortPct, change4w }) => (
              <tr key={code}>
                <th scope="row">
                  <StockCell code={code} name={name} />
                </th>
                <td className="is-num">{fixed(shortPct, 2)}%</td>
                <td className="is-num">
                  <Delta value={change4w} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
