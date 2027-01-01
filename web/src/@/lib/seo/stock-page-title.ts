/**
 * Max length for the stock Overview <title> before the root layout appends
 * " | Shorted" (10 chars), keeping rendered titles inside Google's ~60-64 char
 * SERP display width without truncating long company names such as
 * "Commonwealth Bank of Australia" (73 chars rendered).
 */
export const STOCK_PAGE_TITLE_MAX = 54;

/**
 * The stock Overview's <title>, before the root template appends " | Shorted".
 *
 * Kept under Google's ~60-character display width: the old form,
 * "4DX Short Interest — 4Dmedical (ASX:4DX) | 10.91% Shorted | Shorted"
 * (about 70 characters), was cut off in results, and Search Console showed
 * stock pages at positions 3-4 with click-through under 1% (LOT, 15 Oct 2026).
 * The code and "Short Interest" lead because that is how the per-ticker
 * queries are phrased ("4dx short interest", "droneshield short interest").
 * When the full parenthetical company name exceeds the budget, ", ASX" is
 * dropped first and then the company name is left to the meta description and
 * H1 (matching stockTabTitle).
 */
export function stockPageTitle(
  code: string,
  companyName: string,
  percent: string | null,
): string {
  const level = percent ? `: ${percent}%` : "";
  if (!companyName) {
    return `${code} Short Interest${level} | ASX Short Position Data`;
  }
  const withExchange = `${code} Short Interest${level} (${companyName}, ASX)`;
  if (withExchange.length <= STOCK_PAGE_TITLE_MAX) {
    return withExchange;
  }
  const withoutExchange = `${code} Short Interest${level} (${companyName})`;
  if (withoutExchange.length <= STOCK_PAGE_TITLE_MAX) {
    return withoutExchange;
  }
  return `${code} Short Interest${level} | ASX Short Data`;
}
