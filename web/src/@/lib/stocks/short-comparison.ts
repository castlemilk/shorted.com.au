/** Dates are ASIC position dates (YYYY-MM-DD), not publication times. */
export interface ShortPoint {
  date: string;
  pct: number;
  totalProductInIssue?: number;
  /** The shares on issue changed since the preceding observation. */
  basisChanged?: boolean;
}

export type ComparisonReason = "missing-dates" | "consolidation" | "shares-on-issue";
export type ShortComparison =
  | { change: number; from: string; to: string; reason?: never }
  | { change: null; reason: ComparisonReason };

const unavailable = { change: null, reason: "missing-dates" } as const;

// ASX notice 1334.26.11. Never join or rescale the two lines.
// https://asxonline.com/content/asxonline/public/notices/2026/november/1334.26.11.html
function crossesConsolidation(code: string, from: string, to: string) {
  return /^(ZIP|ZIPDC)$/i.test(code.trim()) && from < "2026-12-02" && to >= "2026-11-23";
}

function validDate(date: string) {
  const ms = Date.parse(date);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date;
}

/** A change needs two ordered observations on a comparable basis. */
export function compareShortPositions(
  code: string,
  first: ShortPoint,
  last: ShortPoint,
  basisChanged = false,
): ShortComparison {
  if (
    !validDate(first.date) ||
    !validDate(last.date) ||
    first.date >= last.date ||
    !Number.isFinite(first.pct) ||
    !Number.isFinite(last.pct) ||
    first.pct < 0 ||
    last.pct < 0
  )
    return unavailable;
  if (crossesConsolidation(code, first.date, last.date)) {
    return { change: null, reason: "consolidation" };
  }
  const a = first.totalProductInIssue;
  const b = last.totalProductInIssue;
  const differentCounts = a !== undefined && b !== undefined && a > 0 && b > 0 && a !== b;
  if (basisChanged || last.basisChanged === true || differentCounts) {
    return { change: null, reason: "shares-on-issue" };
  }
  return { change: last.pct - first.pct, from: first.date, to: last.date };
}

/** Take the last report on or before the cut-off in the sorted daily series. */
export function trailingComparison(
  code: string,
  points: readonly ShortPoint[],
  days: number,
): ShortComparison {
  const latest = points.at(-1);
  if (!latest || !validDate(latest.date) || !Number.isInteger(days) || days <= 0)
    return unavailable;
  const cutoff = new Date(Date.parse(latest.date) - days * 86_400_000).toISOString().slice(0, 10);
  let changed = !!latest.basisChanged;
  for (let i = points.length - 2; i >= 0; i--) {
    const point = points[i]!;
    if (point.date >= points[i + 1]!.date || !validDate(point.date)) return unavailable;
    if (point.date <= cutoff) return compareShortPositions(code, point, latest, changed);
    changed ||= !!point.basisChanged;
  }
  return unavailable;
}

export function comparisonNote(reason: ComparisonReason, label: string) {
  if (reason === "consolidation")
    return `${label} comparison unavailable across the share consolidation.`;
  if (reason === "shares-on-issue")
    return `${label} comparison unavailable because shares on issue changed.`;
  return `${label} comparison unavailable for these report dates.`;
}

export function describeShortMove(value: number): string {
  const magnitude = Math.abs(value).toFixed(2);
  if (magnitude === "0.00") return "been unchanged to two decimal places";
  return `${value > 0 ? "risen" : "fallen"} ${magnitude} percentage point${magnitude === "1.00" ? "" : "s"}`;
}
