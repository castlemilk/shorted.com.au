"use client";

import Link from "next/link";
import { stockTabHref, stockTabLabel } from "~/@/lib/stocks/stock-tabs";
import { openStockTab } from "./open-tab";
import { useUpliftPathname } from "../use-uplift-pathname";

/** Stocks / CODE / tab. The structured data for it is in each page. */
export function StockTrail({ stockCode }: { stockCode: string }) {
  const tab = openStockTab(useUpliftPathname());
  return (
    <nav aria-label="Breadcrumb" className="sh-trail">
      <ol>
        <li>
          <Link href="/stocks" prefetch={false}>
            Stocks
          </Link>
        </li>
        <li>
          {tab === "overview" ? (
            <span aria-current="page">{stockCode}</span>
          ) : (
            <Link href={stockTabHref(stockCode, "overview")} prefetch={false}>
              {stockCode}
            </Link>
          )}
        </li>
        {tab !== "overview" && (
          <li>
            <span aria-current="page">{stockTabLabel(tab)}</span>
          </li>
        )}
      </ol>
    </nav>
  );
}
