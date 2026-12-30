/** The alert opens a point above the stock's level, as the current header sets it. */
export function alertHref(code: string, pct: number | undefined): string {
  const threshold = pct !== undefined && pct > 0 ? Math.min(95, Math.ceil(pct + 1)) : 5;
  return `/alerts?stock=${encodeURIComponent(code)}&threshold=${threshold}`;
}
