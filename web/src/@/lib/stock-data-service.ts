"use client";

// Stock data service using market data API
import { createSeriesCache, type SeriesCacheStats } from "@paprika/chart-kit/cache";
import { isAbortError, retryWithBackoff, shouldRetryConnectError } from "~/@/lib/retry";

export const QUOTE_REFRESH_INTERVAL_MS = 30 * 60 * 1000;
const QUOTES_PER_REQUEST = 50;

const symbolQuoteCache = createSeriesCache<StockQuote>({
  ttlMs: 60_000,
  staleTtlMs: 4 * 60_000,
  maxEntries: 256,
});

const quoteBatchCache = createSeriesCache<Map<string, StockQuote>>({
  ttlMs: 60_000,
  staleTtlMs: 4 * 60_000,
  maxEntries: 64,
  shouldCache: (m) => m.size > 0,
});

const historicalSeriesCache = createSeriesCache<HistoricalDataPoint[]>({
  ttlMs: 5 * 60_000,
  staleTtlMs: 25 * 60_000,
  maxEntries: 200,
  shouldCache: (rows) => rows.length > 0,
});

const correlationMatrixCache = createSeriesCache<CorrelationMatrix>({
  ttlMs: 5 * 60_000,
  staleTtlMs: 25 * 60_000,
  maxEntries: 64,
  shouldCache: (matrix) => Object.keys(matrix).length > 0,
});

export function clearStockDataCache(): void {
  symbolQuoteCache.clear();
  quoteBatchCache.clear();
  historicalSeriesCache.clear();
  correlationMatrixCache.clear();
}

export function getStockDataCacheStats(): {
  quotes: SeriesCacheStats;
  historical: SeriesCacheStats;
  correlations: SeriesCacheStats;
} {
  return {
    quotes: quoteBatchCache.getStats(),
    historical: historicalSeriesCache.getStats(),
    correlations: correlationMatrixCache.getStats(),
  };
}

class QuoteRequestError extends Error {
  // Reuse the existing monthly/per-minute retry policy for HTTP 429s.
  readonly code: number | undefined;
  constructor(readonly status: number, readonly metadata: Headers) {
    super(`Market data API returned ${status} for quotes`);
    this.code = status === 429 ? 8 : undefined;
  }
}

export interface StockQuote {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  previousClose: number;
  volume?: number;
  high?: number;
  low?: number;
  open?: number;
}

export interface HistoricalDataPoint {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  adjustedClose?: number;
}

export type CorrelationMatrix = Record<string, Record<string, number>>;

export interface SectorPerformance {
  sector: string;
  performance: number;
  volume: number;
  topGainers: string[];
  topLosers: string[];
}

export interface StockSearchResult {
  product_code: string;
  name: string;
  percentage_shorted: number;
  total_product_in_issue: number;
  reported_short_positions: number;
  // Enriched optional fields
  industry?: string;
  tags?: string[];
  companyName?: string;
  logo_url?: string; // From API (snake_case)
  logoUrl?: string; // Normalized (camelCase)
  currentPrice?: number;
  priceChange?: number;
  marketCap?: number;
  peRatio?: number;
  beta?: number;
}

export interface StockSearchResponse {
  query: string;
  stocks: StockSearchResult[];
  count: number;
}

/**
 * Get multiple stock quotes from market data API (Connect RPC)
 */
export async function getMultipleStockQuotes(
  stockCodes: string[],
  signal?: AbortSignal,
): Promise<Map<string, StockQuote>> {
  if (stockCodes.length === 0) return new Map();

  const normalized = stockCodes.map((code) => code.toUpperCase());
  // The route answers at most this many at once, and refuses a longer list whole.
  if (normalized.length > QUOTES_PER_REQUEST) {
    const batches = Array.from(
      { length: Math.ceil(normalized.length / QUOTES_PER_REQUEST) },
      (_, i) => normalized.slice(i * QUOTES_PER_REQUEST, (i + 1) * QUOTES_PER_REQUEST),
    );
    const answers = await Promise.all(batches.map((codes) => getMultipleStockQuotes(codes, signal)));
    return new Map(answers.flatMap((quotes) => [...quotes]));
  }
  const cachedAll = new Map<string, StockQuote>();
  let allCached = true;
  for (const code of normalized) {
    const hit = symbolQuoteCache.peek(code);
    if (hit) {
      cachedAll.set(code, hit);
    } else {
      allCached = false;
      break;
    }
  }
  if (allCached && cachedAll.size > 0) {
    return cachedAll;
  }

  const runFetch = async (): Promise<Map<string, StockQuote>> => {
    try {
      return await retryWithBackoff(
        async () => {
          const response = await fetch("/api/market-data/multiple-quotes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              stockCodes: normalized,
            }),
            signal,
          });

          if (!response.ok) {
            throw new QuoteRequestError(response.status, response.headers ?? new Headers());
          }

          const apiResponse = (await response.json()) as {
            prices: Record<
              string,
              {
                stockCode: string;
                date: string;
                open?: number;
                high?: number;
                low?: number;
                close: number;
                volume?: string | number;
                adjustedClose?: number;
                change?: number;
                changePercent?: number;
              }
            >;
          };

          const quotes = new Map<string, StockQuote>();
          if (apiResponse.prices) {
            Object.entries(apiResponse.prices).forEach(([symbol, price]) => {
              // Connect's protobuf JSON omits zero-valued scalars. A flat day's
              // missing change must stay zero in portfolio and sector arithmetic.
              const change = price.change ?? 0;
              const quote: StockQuote = {
                symbol: price.stockCode,
                price: price.close,
                change,
                changePercent: price.changePercent ?? 0,
                previousClose: price.close - change,
                volume: Number(price.volume ?? 0),
                high: price.high ?? 0,
                low: price.low ?? 0,
                open: price.open ?? 0,
              };
              quotes.set(symbol, quote);
              symbolQuoteCache.set(symbol.toUpperCase(), quote);
            });
          }
          return quotes;
        },
        {
          maxRetries: 3, initialDelayMs: 500, signal,
          shouldRetry: (error) => {
            if (error instanceof QuoteRequestError && error.status >= 400 && error.status < 500 &&
              error.status !== 408 && error.status !== 429) return false;
            return shouldRetryConnectError(error);
          },
        },
      );
    } catch (error) {
      if ((signal?.aborted ?? false) || isAbortError(error)) throw error;
      console.warn(
        "Failed to fetch stock quotes after retries:",
        error instanceof Error ? error.message : String(error),
      );
      // Not an empty answer: a portfolio would be worth $0, and a sector would have moved 0%.
      throw error;
    }
  };

  if (signal) {
    return runFetch();
  }

  const batchKey = [...new Set(normalized)].sort().join(",");
  const result = await quoteBatchCache.getOrFetch(batchKey, runFetch);
  return new Map(result);
}

/**
 * Get historical data from market data API via Next.js API route
 */
export async function getHistoricalData(
  stockCode: string,
  period = "1m",
): Promise<HistoricalDataPoint[]> {
  const code = stockCode.toUpperCase();
  const normalizedPeriod = period.toLowerCase();
  const cacheKey = `${code}:${normalizedPeriod}`;

  return historicalSeriesCache.getOrFetch(cacheKey, async () => {
    try {
      return await retryWithBackoff(
        async () => {
          const response = await fetch(
            `/api/market-data/historical?stockCode=${encodeURIComponent(code)}&period=${encodeURIComponent(normalizedPeriod)}`,
          );

          if (!response.ok) {
            throw new Error(
              `Market data API returned ${response.status} for ${stockCode}`,
            );
          }

          const apiResponse = (await response.json()) as {
            prices?: Array<{
              stockCode: string;
              date: string;
              open: number;
              high: number;
              low: number;
              close: number;
              volume: string;
              adjustedClose: number;
              change: number;
              changePercent: number;
            }>;
          };

          if (!apiResponse.prices || apiResponse.prices.length === 0) {
            // No data for this stock is not a transient error — don't retry
            return [];
          }

          return apiResponse.prices.map((price) => ({
            date:
              price.date?.split("T")[0] ??
              new Date().toISOString().split("T")[0]!,
            open: price.open,
            high: price.high,
            low: price.low,
            close: price.close,
            volume: parseInt(price.volume, 10),
            adjustedClose: price.adjustedClose,
          }));
        },
        { maxRetries: 3, initialDelayMs: 500 },
      );
    } catch (error) {
      console.warn(
        `Failed to fetch historical data for ${stockCode} after retries:`,
        error instanceof Error ? error.message : String(error),
      );
      // Not an empty answer: a chart keeps that for half an hour as "no prices".
      throw error;
    }
  });
}

/**
 * Get correlation matrix from market data API
 */
export async function getCorrelationMatrix(
  stockCodes: string[],
  period = "1y",
): Promise<CorrelationMatrix> {
  const normalized = stockCodes.map((code) => code.toUpperCase());
  const normalizedPeriod = period.toLowerCase();
  const cacheKey = `${[...new Set(normalized)].sort().join(",")}:${normalizedPeriod}`;

  return correlationMatrixCache.getOrFetch(cacheKey, () =>
    retryWithBackoff(
      async () => {
        const response = await fetch("/api/market-data/correlations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stockCodes: normalized,
            period: normalizedPeriod,
          }),
        });

        if (!response.ok) {
          throw new Error(
            `Market data API returned ${response.status} for correlations`,
          );
        }

        const data = (await response.json()) as {
          correlations: Record<
            string,
            { correlations?: Record<string, number> }
          >;
        };
        const matrix: CorrelationMatrix = {};

        Object.entries(data.correlations ?? {}).forEach(
          ([stock1, correlationRow]) => {
            if (correlationRow?.correlations) {
              matrix[stock1] = correlationRow.correlations;
            }
          },
        );

        return matrix;
      },
      { maxRetries: 3, initialDelayMs: 500 },
    ),
  );
}

/**
 * How each sector's largest stocks moved on the last trading day, on average. A sector with no
 * quote at all is left out: "0.00%" would say that it did not move.
 */
export async function getSectorPerformance(
  _period = "1d",
  signal?: AbortSignal,
): Promise<SectorPerformance[]> {
  // Major ASX sectors with representative stocks
  const sectors = [
    { name: "Financials", stocks: ["CBA", "WBC", "ANZ", "NAB"] },
    { name: "Materials", stocks: ["BHP", "RIO", "FMG", "NST"] },
    { name: "Healthcare", stocks: ["CSL", "COH", "SHL", "RMD"] },
    { name: "Consumer Staples", stocks: ["WOW", "COL", "WES", "TWE"] },
    { name: "Energy", stocks: ["WDS", "STO", "ORG", "BPT"] },
    { name: "Technology", stocks: ["XRO", "WTC", "CPU", "TNE"] },
  ];

  // The proxy already accepts multiple symbols. Fetch all six sectors together
  // instead of making six separate requests on every widget refresh.
  const quotes = await getMultipleStockQuotes(
    sectors.flatMap((sector) => sector.stocks),
    signal,
  );

  return sectors.flatMap((sector) => {
    let totalPerformance = 0;
    let totalVolume = 0;
    const performances: { symbol: string; change: number }[] = [];

    for (const symbol of sector.stocks) {
      const quote = quotes.get(symbol);
      if (!quote) continue;
      totalPerformance += quote.changePercent;
      totalVolume += quote.volume ?? 0;
      performances.push({ symbol, change: quote.changePercent });
    }

    if (performances.length === 0) return [];
    performances.sort((a, b) => b.change - a.change);

    return {
      sector: sector.name,
      // Over the quotes there are. A stock without one is not a stock that stood still.
      performance: totalPerformance / performances.length,
      volume: totalVolume,
      topGainers: performances.slice(0, 2).map((p) => p.symbol),
      topLosers: performances.slice(-2).map((p) => p.symbol),
    };
  });
}

/**
 * Get single stock quote
 */
export async function getStockPrice(
  stockCode: string,
  signal?: AbortSignal,
): Promise<StockQuote | null> {
  try {
    const quotes = await getMultipleStockQuotes([stockCode], signal);
    return quotes.get(stockCode.toUpperCase()) ?? null;
  } catch (error) {
    if ((signal?.aborted ?? false) || isAbortError(error)) throw error;
    console.error(`Error fetching stock price for ${stockCode}:`, error);
    return null;
  }
}

/**
 * Service status for debugging
 */
export async function getServiceStatus(): Promise<{ marketDataAPI: boolean }> {
  try {
    const response = await fetch("/api/health", {
      method: "GET",
      signal: AbortSignal.timeout(5000),
    });
    return { marketDataAPI: response.ok };
  } catch {
    return { marketDataAPI: false };
  }
}

/**
 * Validates if a product code meets the backend API requirements
 * Product codes must be 3-4 alphanumeric characters
 */
function isValidProductCode(code: string): boolean {
  return /^[A-Za-z0-9]{3,4}$/.test(code);
}

export interface StockSearchFilters {
  industry: string | null;
  marketCap: string | null;
  tags: string[];
}

/** How long a search waits for the prices and sizes of its matches. */
const PRICES_WITHIN_MS = 1500;
const DETAILS_WITHIN_MS = 3000;
const DETAILS_AT_ONCE = 4;

/**
 * Search stocks with enriched metadata (industry, logo, current price)
 * Uses Connect RPC SearchStocks which uses Algolia with PostgreSQL fallback
 *
 * It rejects when the search failed: an empty list means that nothing matched.
 * Prices and sizes that do not arrive leave the matches without them.
 */
export async function searchStocksEnriched(
  query: string,
  filters?: StockSearchFilters,
  limit = 10,
): Promise<StockSearchResult[]> {
  // Dynamic import to avoid circular dependencies and work in client context
  const { searchStocks } = await import("~/app/actions/searchStocks");
  const answer = await searchStocks(query, limit * 2);
  if (!answer) throw new Error("The stock search did not answer");

  const industry = filters?.industry?.toLowerCase();
  const tags = filters?.tags ?? [];
  const size = filters?.marketCap;
  const matches = answer.stocks.filter(
    (stock) =>
      (!industry || stock.industry.toLowerCase() === industry) &&
      (tags.length === 0 || tags.some((tag) => stock.tags.includes(tag))),
  );
  // A size is only known once the details are here, so ask for all of them.
  const candidates = size ? matches : matches.slice(0, limit);
  const codes = candidates.map((s) => s.productCode).filter(isValidProductCode);

  const [prices, details] = await Promise.all([
    pricesInTime(codes),
    detailsInTime(codes),
  ]);
  if (size && codes.length > 0 && details.size === 0)
    throw new Error("The company sizes did not load");

  return candidates
    .map((stock): StockSearchResult => {
      const quote = prices.get(stock.productCode.toUpperCase());
      const info = details.get(stock.productCode)?.financialStatements?.info;
      return {
        product_code: stock.productCode,
        name: stock.name,
        percentage_shorted: stock.percentageShorted,
        total_product_in_issue: Number(stock.totalProductInIssue),
        reported_short_positions: Number(stock.reportedShortPositions),
        industry: stock.industry,
        tags: stock.tags,
        logoUrl: stock.logoUrl,
        companyName: stock.name,
        currentPrice: quote?.price,
        priceChange: quote?.changePercent,
        marketCap: info?.marketCap,
        peRatio: info?.peRatio,
        beta: info?.beta,
      };
    })
    .filter(({ marketCap }) => !size || isOfSize(marketCap, size))
    .slice(0, limit);
}

/** The sizes of MARKET_CAP_RANGES. A company whose size is not known has none. */
function isOfSize(marketCap: number | undefined, size: string): boolean {
  if (!marketCap || marketCap <= 0) return false;
  if (size === "large") return marketCap > 10e9;
  if (size === "mid") return marketCap >= 2e9 && marketCap <= 10e9;
  if (size === "small") return marketCap < 2e9;
  return true;
}

/** All prices in one request, or none when they fail or take too long. */
async function pricesInTime(codes: string[]): Promise<Map<string, StockQuote>> {
  if (codes.length === 0) return new Map();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PRICES_WITHIN_MS);
  try {
    return await getMultipleStockQuotes(codes, controller.signal);
  } catch (error) {
    if (!controller.signal.aborted) console.error("Error fetching prices for a search:", error);
    return new Map();
  } finally {
    clearTimeout(timer);
  }
}

/** The details that arrive in time, a few requests at once so as not to flood the API. */
async function detailsInTime(codes: string[]) {
  const { fetchStockDetailsClient } = await import("@/lib/client-api");
  const found = new Map<
    string,
    NonNullable<Awaited<ReturnType<typeof fetchStockDetailsClient>>>
  >();
  const left = codes.slice();
  let open = true;
  const work = async () => {
    for (let code = left.shift(); open && code; code = left.shift()) {
      const details = await fetchStockDetailsClient(code).catch(() => undefined);
      if (open && details) found.set(code, details);
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(Array.from({ length: DETAILS_AT_ONCE }, work)),
    new Promise((resolve) => {
      timer = setTimeout(resolve, DETAILS_WITHIN_MS);
    }),
  ]);
  clearTimeout(timer);
  open = false;
  return found;
}
