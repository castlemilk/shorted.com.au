import { trailingComparison, type ShortPoint } from "../stocks/short-comparison";

/** Use the same daily observations and comparison rules as the visible header. */
export function thirtyDayChange(points: readonly ShortPoint[], code: string): number | null {
  return trailingComparison(code, points, 30).change;
}

export function thirtyDayChangeClause(points: readonly ShortPoint[], code: string): string {
  const change = thirtyDayChange(points, code);
  if (change === null) return "";
  const magnitude = Math.abs(change).toFixed(2);
  if (magnitude === "0.00") return ", unchanged to two decimal places over 30 days";
  const word = change > 0 ? "up" : "down";
  return `, ${word} ${magnitude} percentage points in 30 days`;
}
