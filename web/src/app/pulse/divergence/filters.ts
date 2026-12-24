import {
  divergenceRowsToCsv,
  type DivergenceRow,
  type DivergenceSignalKind,
  type DivergenceSummary,
} from "~/@/lib/signals/divergence";

export type FilterKind = "all" | DivergenceSignalKind;

export const FILTER_OPTIONS: ReadonlyArray<{
  id: FilterKind;
  label: string;
  description: string;
}> = [
  {
    id: "all",
    label: "All signals",
    description: "Every ASX stock with ≥ 2% short interest and recent substantial-holder filings.",
  },
  {
    id: "bullish_divergence",
    label: "Institutions buying vs. shorts",
    description: "Substantial holders or directors accumulating while short interest remains elevated.",
  },
  {
    id: "squeeze_fuel",
    label: "Shorts covering + buying",
    description: "Short positions falling while substantial holders are adding.",
  },
  {
    id: "bearish_alignment",
    label: "Shorts + holders exiting",
    description: "Substantial holders reducing or ceasing while short interest is elevated.",
  },
];

export function formatAudCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(0)}k`;
  return `$${Math.round(value)}`;
}

export function filterRows(
  rows: readonly DivergenceRow[],
  filter: FilterKind,
  query: string,
): DivergenceRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (filter !== "all" && row.signal !== filter) return false;
    if (!q) return true;
    return (
      row.code.toLowerCase().includes(q) ||
      row.name.toLowerCase().includes(q) ||
      row.latestNotice.holder.toLowerCase().includes(q)
    );
  });
}

export function countOf(summary: DivergenceSummary, id: FilterKind): number {
  switch (id) {
    case "all":
      return summary.counts.total;
    case "bullish_divergence":
      return summary.counts.bullishDivergence;
    case "squeeze_fuel":
      return summary.counts.squeezeFuel;
    case "bearish_alignment":
      return summary.counts.bearishAlignment;
  }
}

/** Saves the rows as a CSV file. */
export function downloadRows(rows: readonly DivergenceRow[], asOf: string | null): void {
  const csv = divergenceRowsToCsv(rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `shorted-divergence-signals-${asOf ?? "latest"}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
