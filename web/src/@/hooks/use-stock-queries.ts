"use client";

import { useQuery, useQueries } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { shouldRetryQuery } from "@/lib/query-client";
import {
  getMultipleStockQuotes,
  getHistoricalData,
  getStockPrice,
  QUOTE_REFRESH_INTERVAL_MS,
  type StockQuote,
  type HistoricalDataPoint,
} from "@/lib/stock-data-service";
import {
  fetchStockClient,
  fetchStockDataClient,
  fetchStockDetailsClient,
  fetchStockDataWindowClient,
  fetchStockPricesClient,
  fetchTopShortsClient,
  type ClientDateWindow,
} from "@/lib/client-api";
import type { TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";

// Short positions (ASIC T+4, refreshed by the daily sync), end-of-day prices,
// top-shorts MV, and company details all change at most once per trading day.
// Keep them fresh for 30 minutes so revisiting a stock/widget doesn't refetch
// data that is identical all day. Quotes also come from daily snapshots.
const DAILY_STALE = 30 * 60 * 1000;

/**
 * Hook for fetching multiple stock quotes with automatic deduplication
 * Uses sorted, comma-joined codes as cache key for deduplication
 */
export function useStockQuotes(codes: string[]) {
  const symbols = [...new Set(codes.map((code) => code.toUpperCase()))].sort();
  return useQuery({
    queryKey: queryKeys.stock.quotes(symbols),
    queryFn: ({ signal }) => getMultipleStockQuotes(symbols, signal),
    enabled: symbols.length > 0,
    staleTime: QUOTE_REFRESH_INTERVAL_MS,
    gcTime: QUOTE_REFRESH_INTERVAL_MS,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

/**
 * Hook for fetching a single stock quote
 */
export function useStockQuote(code: string) {
  const symbol = code.toUpperCase();
  return useQuery({
    queryKey: queryKeys.stock.quote(symbol),
    queryFn: ({ signal }) => getStockPrice(symbol, signal),
    enabled: !!symbol,
    staleTime: QUOTE_REFRESH_INTERVAL_MS,
    gcTime: QUOTE_REFRESH_INTERVAL_MS,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

/**
 * The retry rule for a windowed read (a chart kept as posted): the app's rule,
 * except that NotFound is retried too, because the stock service answers a
 * database error on GetStockData with NotFound; a stock it does not know is an
 * empty answer, not an error. Three tries, as the app's rule allows.
 */
export function retryWindowedRead(failureCount: number, error: unknown): boolean {
  if (failureCount >= 3) return false;
  const code =
    error && typeof error === "object" && "code" in error
      ? (error as { code: unknown }).code
      : undefined;
  return code === CODE_NOT_FOUND || shouldRetryQuery(failureCount, error);
}

const CODE_NOT_FOUND = 5;

/**
 * Hook for fetching historical market data (prices). With a `window` (a chart
 * kept as posted) the prices are that date range, from the stock service; the
 * live chart's query is unchanged.
 */
export function useHistoricalData(
  code: string,
  period: string,
  options: { enabled?: boolean; window?: ClientDateWindow } = {},
) {
  const range = options.window;
  return useQuery({
    queryKey: queryKeys.market.historical(code, period, range),
    // A failed windowed read rejects (fetchStockPricesClient), so TanStack retries
    // it rather than caching an empty series for the stale time.
    queryFn: () =>
      range
        ? fetchStockPricesClient(code.toUpperCase(), range)
        : getHistoricalData(code, period),
    enabled: (options.enabled ?? true) && !!code && !!period,
    staleTime: DAILY_STALE, // daily end-of-day prices
    refetchOnWindowFocus: !range, // see useShortTimeSeries
    // getHistoricalData has tried four times itself.
    retry: range ? retryWindowedRead : false,
  });
}

/**
 * Hook for fetching multiple stocks' historical data in parallel
 * Returns an array of query results that can be combined
 */
export function useMultipleHistoricalData(codes: string[], period: string) {
  return useQueries({
    queries: codes.map((code) => ({
      queryKey: queryKeys.market.historical(code, period),
      queryFn: () => getHistoricalData(code, period),
      enabled: !!code && !!period,
      staleTime: DAILY_STALE,
      retry: false,
    })),
    combine: (results) => ({
      data: new Map(
        results
          .map((result, index) => [codes[index], result.data] as [string, HistoricalDataPoint[] | undefined])
          .filter((entry): entry is [string, HistoricalDataPoint[]] => entry[1] !== undefined)
      ),
      isLoading: results.some((r) => r.isLoading),
      isError: results.some((r) => r.isError),
      isPending: results.some((r) => r.isPending),
      refetchFailed: () => Promise.all(results.filter((r) => r.isError).map((r) => r.refetch())),
    }),
  });
}

/**
 * Hook for fetching short position time series data
 */
export function useShortTimeSeries(
  code: string,
  period: string,
  options: { enabled?: boolean; window?: ClientDateWindow } = {},
) {
  const range = options.window;
  return useQuery({
    queryKey: queryKeys.stock.timeSeries(code, period, range),
    queryFn: () =>
      range
        ? fetchStockDataWindowClient(code, period, range)
        : fetchStockDataClient(code, period),
    enabled: (options.enabled ?? true) && !!code && !!period,
    staleTime: DAILY_STALE, // daily (ASIC T+4)
    // A page left open over the day's load asks again when its reader comes back. Otherwise
    // the period on show keeps the day it was opened, and only the others get the new one.
    refetchOnWindowFocus: !range,
    ...(range ? { retry: retryWindowedRead } : {}),
  });
}

/**
 * Hook for fetching multiple short time series in parallel
 */
export function useMultipleShortTimeSeries(codes: string[], period: string) {
  return useQueries({
    queries: codes.map((code) => ({
      queryKey: queryKeys.stock.timeSeries(code, period),
      queryFn: () => fetchStockDataClient(code, period),
      enabled: !!code && !!period,
      staleTime: DAILY_STALE,
    })),
    combine: (results) => ({
      data: new Map(
        results
          .map((result, index) => [codes[index], result.data] as [string, TimeSeriesData | undefined])
          .filter((entry): entry is [string, TimeSeriesData] => entry[1] !== undefined)
      ),
      isLoading: results.some((r) => r.isLoading),
      isError: results.some((r) => r.isError),
      isPending: results.some((r) => r.isPending),
    }),
  });
}

/**
 * Hook for fetching stock details (financial data, metadata)
 */
export function useStockDetails(code: string) {
  return useQuery({
    queryKey: queryKeys.stock.details(code),
    queryFn: () => fetchStockDetailsClient(code),
    enabled: !!code,
    staleTime: DAILY_STALE, // company details change rarely
  });
}

/**
 * Hook for fetching top shorts data
 */
export function useTopShorts(period: string, limit: number) {
  return useQuery({
    queryKey: queryKeys.shorts.top(period, limit),
    queryFn: async () => {
      const result = await fetchTopShortsClient(period, limit, 0);
      // It answers with nothing when it fails. A list of no shorts would read as the market's own.
      if (!result) throw new Error("The top shorts did not load");
      return result.timeSeries;
    },
    staleTime: DAILY_STALE, // daily (ASIC T+4)
  });
}

/**
 * Hook for fetching a single stock's short position data
 */
export function useStockShortPosition(code: string) {
  return useQuery({
    queryKey: queryKeys.shorts.stock(code),
    queryFn: () => fetchStockClient(code),
    enabled: !!code,
    staleTime: DAILY_STALE,
  });
}

/**
 * Hook for fetching multiple stocks' short position data
 */
export function useMultipleStockShortPositions(codes: string[]) {
  return useQueries({
    queries: codes.map((code) => ({
      queryKey: queryKeys.shorts.stock(code),
      queryFn: () => fetchStockClient(code),
      enabled: !!code,
      staleTime: DAILY_STALE,
    })),
    combine: (results) => ({
      data: new Map(
        results
          .map((result, index) => {
            const data = result.data;
            if (!data) return null;
            return [codes[index], data] as [string, typeof data];
          })
          .filter((entry): entry is [string, NonNullable<typeof entry>[1]] => entry !== null)
      ),
      isLoading: results.some((r) => r.isLoading),
      isError: results.some((r) => r.isError),
      isPending: results.some((r) => r.isPending),
    }),
  });
}

/**
 * Combined hook for watchlist data - fetches quotes, historical data, and short positions
 * Optimized to batch requests and deduplicate across widgets
 */
export function useWatchlistData(codes: string[], period: string) {
  const quotes = useStockQuotes(codes);
  const historical = useMultipleHistoricalData(codes, period);
  const shortPositions = useMultipleStockShortPositions(codes);

  return {
    quotes: quotes.data ?? new Map<string, StockQuote>(),
    historicalData: historical.data,
    shortPositions: shortPositions.data,
    isLoading: quotes.isLoading || historical.isLoading || shortPositions.isLoading,
    // Not the short positions: a stock that ASIC does not list has none, and that reads as an error.
    isError: (quotes.isError && !quotes.data) || historical.isError,
    refetchFailed: async () => {
      await Promise.all([
        ...(quotes.isError ? [quotes.refetch()] : []),
        historical.refetchFailed(),
      ]);
    },
  };
}

/**
 * Combined hook for stock chart data - fetches both market and shorts data
 */
export function useStockChartData(
  codes: string[],
  period: string,
  options: { includeMarket?: boolean; includeShorts?: boolean } = {}
) {
  const { includeMarket = true, includeShorts = true } = options;

  const marketData = useMultipleHistoricalData(
    includeMarket ? codes : [],
    period
  );

  const shortsData = useMultipleShortTimeSeries(
    includeShorts ? codes : [],
    period
  );

  return {
    marketData: marketData.data,
    shortsData: shortsData.data,
    isLoading: marketData.isLoading || shortsData.isLoading,
    isError: marketData.isError || shortsData.isError,
    isPending: marketData.isPending || shortsData.isPending,
  };
}
