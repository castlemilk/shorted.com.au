"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { crawlSuburb } from "~/@/lib/housing/crawl-names";
import { dropsFreshness } from "~/@/lib/housing/drops-freshness";
import { fmtPriceShort } from "~/@/lib/housing/price-scale";
import { listSuburbPriceDropsClient } from "~/app/actions/client/getHousingClient";
import { cx } from "../format";
import { SortHeader } from "../page/sort-header";
import { Delta, Section } from "../primitives";
import { StaleNotice } from "./parts";

type SortKey = "count" | "share" | "asking" | "sold" | "max";

const none = <span className="sh-muted">–</span>;

/**
 * Asking and sold prices by suburb from the listing crawl, with the cuts of the last 30 days.
 * The backend ranks, so each heading asks it for its own list, largest first.
 */
export function SuburbDrops({
  stateCode = "",
  title,
  limit = 25,
}: {
  /** One state, or the whole country when empty. */
  stateCode?: string;
  title: string;
  limit?: number;
}) {
  const [sort, setSort] = useState<SortKey>("count");
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["suburb-price-drops", stateCode, sort, limit],
    queryFn: () => listSuburbPriceDropsClient(stateCode, sort, limit),
    staleTime: 30 * 60 * 1000,
    placeholderData: (before) => before,
  });
  const rows = data?.suburbs ?? [];
  const freshness = dropsFreshness(data);
  if (!isLoading && !isFetching && rows.length === 0) return null;

  const heading = (name: SortKey, label: string) => (
    <SortHeader
      name={name}
      label={label}
      sort={{ key: sort, down: true }}
      onSort={({ key }) => setSort(key)}
      num
    />
  );
  return (
    <Section
      id="suburb-drops"
      title={title}
      sub={
        <>
          Average asking and recent sold prices per suburb, with the count of for-sale listings that
          reduced their asking price in the last 30 days. Derived from realestate.com.au and
          domain.com.au listings.
          {sort === "share" &&
            " Share cut ranks only suburbs with at least 20 listings seen in the last 14 days, so one cut among a handful of listings cannot top the board."}{" "}
          {freshness.dataToLabel && (
            <b data-testid="suburb-drops-data-to">{freshness.dataToLabel}.</b>
          )}
        </>
      }
    >
      <StaleNotice freshness={freshness} scope="in this table" testId="suburb-drops-stale" />
      <div className={cx("sh-table-wrap", isFetching && "is-stale")} aria-busy={isFetching}>
        <table className="sh-table sh-table--compact">
          <thead>
            <tr>
              <th scope="col">Suburb</th>
              <th scope="col" className="is-num is-wide">
                For sale
              </th>
              {heading("asking", "Avg asking")}
              {heading("sold", "Avg sold")}
              {heading("count", "Cuts (30d)")}
              {heading("share", "Share cut")}
              {heading("max", "Biggest cut")}
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7}>Loading…</td>
              </tr>
            )}
            {rows.map((row) => {
              const { name, href } = crawlSuburb(row);
              return (
                <tr key={row.regionCode}>
                  <th scope="row">
                    {href ? (
                      <Link href={href} prefetch={false}>
                        {name}
                      </Link>
                    ) : (
                      name
                    )}{" "}
                    <span className="sh-pl-code">{row.stateCode}</span>
                  </th>
                  <td className="is-num is-wide">{row.forSaleCount}</td>
                  <td className="is-num">
                    {row.avgAsking > 0 ? fmtPriceShort(row.avgAsking) : none}
                  </td>
                  <td className="is-num">
                    {row.avgSold > 0 ? fmtPriceShort(row.avgSold) : none}
                    {row.soldCount > 0 && <span className="sh-muted"> ({row.soldCount})</span>}
                  </td>
                  <td className="is-num">
                    {row.droppedListingCount > 0 ? row.droppedListingCount : none}
                  </td>
                  <td className="is-num">
                    {row.droppedShare > 0 ? `${(row.droppedShare * 100).toFixed(1)}%` : none}
                  </td>
                  <td className="is-num">
                    {row.maxDropPct > 0 ? (
                      <Delta
                        value={-Math.round(row.maxDropPct * 100)}
                        unit="%"
                        decimals={0}
                        of="price"
                      />
                    ) : (
                      none
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
