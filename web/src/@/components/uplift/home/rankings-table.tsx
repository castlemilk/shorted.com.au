"use client";

import { useState } from "react";
import Link from "next/link";
import type { HomeStock } from "~/@/lib/uplift/home-shorts";
import { fixed } from "../format";
import { Delta, Icon, NotComparable } from "../primitives";

/**
 * The ranking as a plain table, for a screen reader, a copy or a print. Drawn when it is
 * opened: the same hundred stocks are already in the page's data, and a second copy of them
 * in the HTML is most of a kilobyte a stock.
 */
export function RankingsTable({ stocks, asOf }: { stocks: HomeStock[]; asOf: string }) {
  const [opened, setOpened] = useState(false);
  return (
    <details
      className="sh-disc"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary className="sh-disc-sum">
        <span className="sh-disc-title">Rankings as a table</span>
        <span className="sh-disc-meta">
          {stocks.length} stocks, {asOf}
        </span>
        <Icon name="chevron-down" size={18} />
      </summary>
      {opened && (
        <div className="sh-plain-table">
          <table>
            <caption>
              Short interest as a percentage of shares on issue, ASIC report for {asOf}. The change
              is over three months, in percentage points.
            </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Stock</th>
                <th scope="col">Industry</th>
                <th scope="col">Short</th>
                <th scope="col">3 months</th>
              </tr>
            </thead>
            <tbody>
              {stocks.map((stock) => (
                <tr key={stock.code}>
                  <td className="sh-num">{stock.rank}</td>
                  <th scope="row">
                    <Link href={`/shorts/${stock.code}`} prefetch={false}>
                      <span className="sh-ticker-code">{stock.code}</span> {stock.name}
                    </Link>
                  </th>
                  <td>{stock.industry ?? "–"}</td>
                  <td className="sh-num">{fixed(stock.pct, 2)}%</td>
                  <td>
                    {stock.change === null ? (
                      <NotComparable note={stock.note ?? "No comparable figure"} />
                    ) : (
                      <Delta value={stock.change} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
