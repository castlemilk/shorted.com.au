/** A company's size in a table, or nothing when it is not known. */
export function formatMarketCap(value: number): string {
  if (!value || value <= 0) return "";
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(0)}M`;
  return `$${Math.round(value / 1e3)}K`;
}
