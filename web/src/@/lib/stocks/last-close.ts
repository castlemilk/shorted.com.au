/**
 * A stock's last close in dollars, or null when it is not known. Only the list of a past day
 * carries `finalClose`. One stock's own answer has the market cap instead, which the API works out
 * as the last close times the shares on issue beside it (GetStock in postgres.go), so the close is
 * that sum taken back.
 */
export function lastClose(stock: {
  finalClose?: number;
  marketCap?: number;
  totalProductInIssue?: number;
}): number | null {
  if (stock.finalClose && stock.finalClose > 0) return stock.finalClose;
  const { marketCap = 0, totalProductInIssue = 0 } = stock;
  if (!(marketCap > 0 && totalProductInIssue > 0)) return null;
  // Three decimals: the smallest price step on the ASX is a tenth of a cent.
  const close = Math.round((marketCap / totalProductInIssue) * 1000) / 1000;
  return close > 0 ? close : null;
}
