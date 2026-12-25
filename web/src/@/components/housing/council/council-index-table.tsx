"use client";

import { useMemo, useState } from "react";

import {
  councilColumns,
  sortCouncils,
  type CouncilIndexRow,
  type CouncilSort,
  type SortKey,
} from "./council-index-columns";

export type { CouncilIndexRow };

/**
 * The state council index table, sortable by any column. Missing facts are
 * blank and always sort last in either direction — an absent council median
 * is "no source", not a zero, so it must never top an ascending sort.
 */
export function CouncilIndexTable({
  stateCode, councils, erpYear, medianPeriod, fagYear,
}: {
  stateCode: string;
  councils: readonly CouncilIndexRow[];
  erpYear?: number;
  medianPeriod?: string;
  fagYear?: string;
}) {
  const [sort, setSort] = useState<CouncilSort>({ key: "population", desc: true });
  const columns = useMemo(
    () => councilColumns({ stateCode, councils, erpYear, medianPeriod, fagYear }),
    [stateCode, councils, erpYear, medianPeriod, fagYear],
  );
  const rows = useMemo(() => sortCouncils(councils, columns, sort), [councils, columns, sort]);

  const toggle = (key: SortKey, numeric: boolean) =>
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: numeric }));

  return (
    <div className="overflow-x-auto rounded-xl border border-border/60">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
          <tr>
            {columns.map((col) => {
              const active = sort.key === col.key;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}
                  className={`px-3 py-2 font-medium${col.numeric ? " text-right" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => toggle(col.key, col.numeric)}
                    className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-foreground${active ? " text-foreground" : ""}`}
                  >
                    {col.label}
                    <span aria-hidden className="text-[9px]">{active ? (sort.desc ? "▼" : "▲") : ""}</span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.lgaCode} className="border-t border-border/40">
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={`px-3 py-1.5${col.numeric ? " text-right tabular-nums" : ""}${col.key === "flood" || col.key === "bushfire" ? " text-muted-foreground" : ""}`}
                >
                  {col.cell(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
