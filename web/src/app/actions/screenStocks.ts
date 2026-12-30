import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { ScreenerService } from "~/gen/shorts/v1alpha1/screener_pb";
import { type ScreenStocksResponse, type ScreenerFilters, type ScreenerSortField, type SortDirection } from "~/gen/shorts/v1alpha1/screener_pb";
import { cache } from "react";
import { SHORTS_API_URL, serverFetchWithUserAgent } from "./config";
import { withRetryAndNotFound } from "./withRetry";
import { shortsLatestCacheTags } from "./stockPageCache";

// Matches the /stocks ISR window (`export const revalidate = 3600`), the only
// route that renders this action from a SERVER component (CompanyDirectory).
const SCREENER_ISR_REVALIDATE_SECONDS = 3600;

const inBrowser = typeof window !== "undefined";

// ISR-safe fetch. Without an explicit `next` (or `cache`) option,
// serverFetchWithUserAgent forces `cache: "no-store"` on POSTs at Vercel
// runtime, and a no-store fetch inside an ISR render THROWS
// ("Dynamic server usage: no-store fetch …/ScreenerService/ScreenStocks").
// That made every /stocks regeneration fail — the route could only ever serve
// its KV/route-cache entry, so a frozen cache pinned it stale (prod logs
// 2026-08-21). Passing `next` is the sanctioned fix (see
// createIsrTopShortsClient in getTopShorts.ts and isrEconomyFetch in
// getEconomy.ts). The POST body is a byte array, so serverFetchWithUserAgent
// keeps the response out of Next's data cache and applies the `next` policy to
// the route instead (applyRoutePolicy, config.ts). The regeneration
// COMPLETES instead of throwing. In a browser (screener page, screener widget,
// /embed/top-shorts) the call is the page's own: see searchStocks.ts.
const isrScreenerFetch: typeof fetch = (input, init) =>
  inBrowser
    ? fetch(input, init)
    : serverFetchWithUserAgent(input, {
        ...init,
        next: {
          revalidate: SCREENER_ISR_REVALIDATE_SECONDS,
          tags: shortsLatestCacheTags(),
        },
      } as RequestInit);

export const screenStocks = cache(
  withRetryAndNotFound(
    async (
      filters?: ScreenerFilters,
      sortField?: ScreenerSortField,
      sortDirection?: SortDirection,
      limit = 50,
      offset = 0,
    ): Promise<ScreenStocksResponse> => {
      const transport = createConnectTransport({
        fetch: isrScreenerFetch,
        // From a page, ask our own address, as searchStocks.ts does and says why.
        baseUrl: inBrowser ? "" : SHORTS_API_URL,
      });
      const client = createClient(ScreenerService, transport);
      return await client.screenStocks({
        filters,
        sortField: sortField ?? 0,
        sortDirection: sortDirection ?? 0,
        limit: Number(limit),
        offset: Number(offset),
      });
    },
  ),
);
