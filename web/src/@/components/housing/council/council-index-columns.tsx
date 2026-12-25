import Link from "next/link";
import type { ReactNode } from "react";

import type { CouncilMapRow } from "../council-level-map";
import { councilHref, fmtDensity } from "@/lib/housing/council";
import { fmtInt, fmtSharePct, fmtSignedPct } from "@/lib/housing/council-page";
import { fmtPriceShort } from "@/lib/housing/price-scale";

/** One ListCouncils row as plain JSON (what the server page passes). */
export type CouncilIndexRow = CouncilMapRow;

export type SortKey =
  | "name" | "population" | "growth" | "density" | "median" | "fag" | "approvals" | "irsad" | "flood" | "bushfire";

export interface CouncilColumn {
  key: SortKey;
  label: string;
  value: (c: CouncilIndexRow) => number | string | null;
  cell: (c: CouncilIndexRow) => ReactNode;
  numeric: boolean;
}

export interface CouncilSort {
  key: SortKey;
  desc: boolean;
}

/** The index table's columns: what each sorts by and how it reads. */
export function councilColumns({
  stateCode, councils, erpYear, medianPeriod, fagYear,
}: {
  stateCode: string;
  councils: readonly CouncilIndexRow[];
  erpYear?: number;
  medianPeriod?: string;
  fagYear?: string;
}): CouncilColumn[] {
  const anyHazard = councils.some((c) => c.floodSharePct !== undefined || c.bushfireSharePct !== undefined);
  const cols: CouncilColumn[] = [
    {
      key: "name", label: "Council", numeric: false, value: (c) => c.displayName,
      cell: (c) => {
        const href = councilHref(stateCode, c.slug, true);
        return (
          <>
            {href ? <Link href={href} className="font-medium hover:underline">{c.displayName}</Link> : c.displayName}
            {c.kind === "unincorporated" ? <span className="ml-1.5 text-[10px] text-muted-foreground">unincorporated</span> : null}
          </>
        );
      },
    },
    {
      key: "population", label: `Population${erpYear ? ` (${erpYear})` : ""}`, numeric: true,
      value: (c) => (c.population > 0 ? c.population : null), cell: (c) => (c.population > 0 ? fmtInt(c.population) : ""),
    },
    {
      key: "growth", label: "Growth", numeric: true, value: (c) => c.popGrowthPct ?? null,
      cell: (c) => (c.popGrowthPct !== undefined ? fmtSignedPct(c.popGrowthPct) : ""),
    },
    {
      key: "density", label: "Per km²", numeric: true, value: (c) => c.densityPerSqkm ?? null,
      cell: (c) => (c.densityPerSqkm !== undefined ? fmtDensity(c.densityPerSqkm) : ""),
    },
    {
      key: "median", label: `House median${medianPeriod ? ` (${medianPeriod})` : ""}`, numeric: true,
      value: (c) => (c.councilHouseMedian !== undefined && c.councilHouseMedianPeriod ? c.councilHouseMedian : null),
      cell: (c) =>
        c.councilHouseMedian !== undefined && c.councilHouseMedianPeriod
          ? `${fmtPriceShort(c.councilHouseMedian)}${c.councilHouseMedianPeriod !== medianPeriod ? ` (${c.councilHouseMedianPeriod})` : ""}`
          : "",
    },
    {
      key: "fag", label: `Grant / resident${fagYear ? ` (${fagYear})` : ""}`, numeric: true,
      value: (c) => (c.fagPerResident !== undefined && c.fagYear ? c.fagPerResident : null),
      cell: (c) =>
        c.fagPerResident !== undefined && c.fagYear
          ? `$${fmtInt(c.fagPerResident)}${c.fagYear !== fagYear ? ` (${c.fagYear})` : ""}`
          : "",
    },
    {
      key: "approvals", label: "Approvals / 1,000", numeric: true,
      value: (c) => (c.approvalsThrough ? (c.approvalsPer1000 ?? null) : null),
      cell: (c) => (c.approvalsPer1000 !== undefined && c.approvalsThrough ? c.approvalsPer1000.toFixed(1) : ""),
    },
    {
      key: "irsad", label: "IRSAD", numeric: true, value: (c) => c.seifaIrsadDecile ?? null,
      cell: (c) => c.seifaIrsadDecile ?? "",
    },
  ];
  if (anyHazard) {
    cols.push(
      {
        key: "flood", label: "Flood", numeric: true, value: (c) => c.floodSharePct ?? null,
        cell: (c) => (c.floodSharePct !== undefined ? fmtSharePct(c.floodSharePct) : "–"),
      },
      {
        key: "bushfire", label: "Bushfire", numeric: true, value: (c) => c.bushfireSharePct ?? null,
        cell: (c) => (c.bushfireSharePct !== undefined ? fmtSharePct(c.bushfireSharePct) : "–"),
      },
    );
  }
  return cols;
}

/** Missing facts sort last in either direction; equal ones by name. */
export function sortCouncils(
  councils: readonly CouncilIndexRow[],
  columns: readonly CouncilColumn[],
  sort: CouncilSort,
): CouncilIndexRow[] {
  const col = columns.find((c) => c.key === sort.key) ?? columns[0]!;
  const dir = sort.desc ? -1 : 1;
  return [...councils].sort((a, b) => {
    const va = col.value(a);
    const vb = col.value(b);
    if (va == null && vb == null) return a.displayName.localeCompare(b.displayName);
    if (va == null) return 1;
    if (vb == null) return -1;
    const cmp = typeof va === "string" || typeof vb === "string"
      ? String(va).localeCompare(String(vb))
      : va - vb;
    return cmp !== 0 ? cmp * dir : a.displayName.localeCompare(b.displayName);
  });
}
