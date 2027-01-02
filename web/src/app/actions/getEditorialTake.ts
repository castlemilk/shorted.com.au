import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { unstable_cache } from "next/cache";
import { NewsService } from "~/gen/shorts/v1alpha1/news_pb";
import {
  type EditorialTake,
  type GetEditorialTakeResponse,
  type ListEditorialTakesResponse,
} from "~/gen/shorts/v1alpha1/news_pb";
import { cache } from "react";
import {
  SERVER_SHORTS_API_URL,
  serverFetchOutsideNextCache,
  serverFetchWithUserAgent,
  skipForBuild,
} from "./config";
import { withRetryAndNotFound, withRetryAndThrowNotFound } from "./withRetry";
import { shortsLatestCacheTags } from "./stockPageCache";

// ISR-safe fetch — same bug class as screenStocks.ts: with no explicit `next`
// (or `cache`) option, serverFetchWithUserAgent forces `cache: "no-store"` on
// POSTs at Vercel runtime, and a no-store fetch inside an ISR render throws
// "Dynamic server usage: no-store fetch". These takes are rendered server-side
// by /news/[slug] (`revalidate = 600`) and the /news index cards, so every
// regeneration of those routes was failing on the fetch. 600s matches the
// tightest consuming route; Next usually can't key a streamed Connect POST
// body ("Failed to generate cache key" — benign), the point is the regen
// completes instead of throwing.
const isrEditorialFetch: typeof fetch = (input, init) =>
  serverFetchWithUserAgent(input, {
    ...init,
    next: { revalidate: 600, tags: shortsLatestCacheTags() },
  } as RequestInit);

function createEditorialClient() {
  const transport = createConnectTransport({
    fetch: isrEditorialFetch,
    baseUrl: SERVER_SHORTS_API_URL,
  });
  return createClient(NewsService, transport);
}

async function readEditorialTake(slug: string): Promise<GetEditorialTakeResponse> {
  const client = createEditorialClient();
  return await client.getEditorialTake({ slug });
}

/**
 * One take. Undefined for a slug the API does not know AND for a failed read,
 * so it suits a surface that degrades either way (the social card, the admin
 * preview). A page that ISR caches must tell the two apart:
 * getEditorialTakeOrNotFound.
 */
export const getEditorialTake = cache(withRetryAndNotFound(readEditorialTake));

/**
 * The same read for /news/[slug]: a slug the API does not know (Connect
 * NotFound; GetEditorialTake answers a database error with Internal) throws
 * NotFoundError, and undefined means only that the read failed, so the page
 * can fail its render instead of caching a 404 for the revalidate.
 */
export const getEditorialTakeOrNotFound = cache(withRetryAndThrowNotFound(readEditorialTake));

export const listEditorialTakes = cache(
  withRetryAndNotFound(
    async (
      limit: number = 20, // eslint-disable-line @typescript-eslint/no-inferrable-types
      offset: number = 0, // eslint-disable-line @typescript-eslint/no-inferrable-types
      stockCode: string = "", // eslint-disable-line @typescript-eslint/no-inferrable-types
    ): Promise<ListEditorialTakesResponse> => {
      const client = createEditorialClient();
      return await client.listEditorialTakes({ limit, offset, stockCode });
    },
  ),
);

export interface StockEditorialTakeSummary {
  slug: string;
  headline: string;
  wordCount: number;
  publishedAtSeconds: number;
}

const STOCK_EDITORIAL_TAKES_TIMEOUT_MS = 1500;

/**
 * Published Shorted editorial takes (/news/<slug>) for a single stock's
 * Overview page. Fast-failing (1.5s hard timeout, no retry) and cached via
 * unstable_cache so it never stalls stock navigation or ISR regeneration.
 */
export const getStockEditorialTakes = cache(
  async (
    stockCode: string,
    limit: number = 3, // eslint-disable-line @typescript-eslint/no-inferrable-types
  ): Promise<StockEditorialTakeSummary[]> => {
    if (skipForBuild()) return [];
    const code = stockCode.toUpperCase();
    const read = unstable_cache(
      async (): Promise<StockEditorialTakeSummary[]> => {
        const transport = createConnectTransport({
          fetch: (input, init) =>
            serverFetchOutsideNextCache(input, {
              ...init,
              signal: AbortSignal.timeout(STOCK_EDITORIAL_TAKES_TIMEOUT_MS),
            }),
          baseUrl: SERVER_SHORTS_API_URL,
        });
        const client = createClient(NewsService, transport);
        const res = await client.listEditorialTakes({
          limit,
          offset: 0,
          stockCode: code,
        });
        return (res.takes ?? []).flatMap(
          (take: EditorialTake): StockEditorialTakeSummary[] => {
            const seconds = take.publishedAt?.seconds
              ? Number(take.publishedAt.seconds)
              : 0;
            if (!take.slug || !take.headline || seconds <= 0) return [];
            return [
              {
                slug: take.slug,
                headline: take.headline,
                wordCount: take.wordCount,
                publishedAtSeconds: seconds,
              },
            ];
          },
        );
      },
      ["stock-editorial-takes", code, String(limit), "v1"],
      {
        revalidate: 3600,
        tags: [...shortsLatestCacheTags(), `editorial-takes:${code}`],
      },
    );
    return await read();
  },
);
