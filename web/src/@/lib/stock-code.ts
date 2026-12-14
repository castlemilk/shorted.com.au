// Heuristic filter for stock codes coming out of the news-aggregator's
// keyword extractor. The aggregator regex-matches uppercase 3-4 letter
// tokens against the headline, which catches a lot of English stop words
// that happen to share their casing with valid tickers (NEW, BUY, GOLD,
// HAS, FOR, etc.). Those false-positives end up on news cards as
// clickable $TICKER chips that link to /shorts/CODE → 404.
//
// We can't easily fix the matcher server-side without a full re-classify
// pass on existing rows, so the frontend treats anything in this deny
// list as "no stock code" until the data is cleaned.

const STOP_WORDS = new Set<string>([
  // Common English words & non-ASX acronyms seen in production news_articles.stock_code
  "MARKET",
  "NEW",
  "BUY",
  "SELL",
  "BOND",
  "BONDS",
  "GOLD",
  "HAS",
  "FOR",
  "ARE",
  "AGO",
  "AVG",
  "VLW",
  "ITS",
  "ASX",
  "CEO",
  "CFO",
  "COO",
  "CTO",
  "CIO",
  "AGM",
  "EGM",
  "IPO",
  "ETF",
  "ETFS",
  "ESG",
  "RBA",
  "FED",
  "CPI",
  "GDP",
  "PPI",
  "PMI",
  "ATO",
  "ABS",
  "ASIC",
  "APRA",
  "ACCC",
  "OPEC",
  "NBN",
  "USD",
  "AUD",
  "EUR",
  "GBP",
  "JPY",
  "CNY",
  "NZD",
  "USA",
  "OIL",
  "GAS",
  "LNG",
  "AI",
  "EV",
  "FY",
  "HY",
  "Q1",
  "Q2",
  "Q3",
  "Q4",
  "EPS",
  "EBIT",
  "ROE",
  "ROA",
  "DCF",
  "WACC",
  "YOY",
  "QOQ",
  "MOM",
  "NVDA",
  "TSLA",
  "AAPL",
  "MSFT",
  "META",
  "AMZN",
  "GOOG",
  "NFLX",
  "NYSE",
  "FTSE",
  "AND",
  "THE",
  "ANY",
  "ALL",
  "ONE",
  "TWO",
  "OLD",
  "LOW",
  "HIGH",
  "TOP",
  "BIG",
  "MORE",
  "LESS",
  "YOU",
  "OUR",
  "OUT",
  "GET",
  "WIN",
  "BAD",
  "RAW",
  "RED",
  "HOT",
  "WHY",
  "HOW",
  "WHO",
  "NOW",
  "DAY",
  "WAY",
]);

export function isValidStockCode(code: string | undefined | null): boolean {
  if (!code) return false;
  const trimmed = code.trim().toUpperCase();
  if (trimmed.length < 2 || trimmed.length > 5) return false;
  if (!/^[A-Z0-9]+$/.test(trimmed)) return false;
  if (STOP_WORDS.has(trimmed)) return false;
  return true;
}

/**
 * Whether /shorts/[code] can serve this security at all.
 *
 * Stricter than {@link isValidStockCode} (which is the search/UI acceptance
 * rule): the API's GetStock rejects anything outside 3-4 alphanumerics, so a
 * five-character deferred-settlement or hybrid code (SGLLV, ATBHQ) that the
 * ASIC feed still reports is a guaranteed 404 as a page. Callers that render
 * feed rows use this to decide between a link and plain text.
 */
export function hasStockPage(code: string | undefined | null): boolean {
  if (!code) return false;
  return /^[A-Z0-9]{3,4}$/i.test(code.trim());
}

/**
 * Combined guard for rendering clickable links to `/shorts/[code]` from
 * untrusted/extracted feeds (news cards, banners, market moves).
 *
 * Requires both the API's 3-4 alphanumeric format ({@link hasStockPage}) and
 * exclusion of common English words / macro acronyms ({@link STOP_WORDS}) so
 * extracted headline tokens never turn into crawlable 404 links.
 */
export function isLinkableStockCode(
  code: string | undefined | null,
): code is string {
  if (!code) return false;
  const trimmed = code.trim().toUpperCase();
  if (!hasStockPage(trimmed)) return false;
  if (STOP_WORDS.has(trimmed)) return false;
  return true;
}
