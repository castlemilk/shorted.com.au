import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { unstable_cache } from "next/cache";
import { NewsService, type GetStockNewsResponse } from "~/gen/shorts/v1alpha1/news_pb";
import type { LooseNewsArticle } from "~/@/lib/home/news";
import { isoTimestampOf } from "~/@/lib/home/series";
import { SERVER_SHORTS_API_URL, serverFetchOutsideNextCache } from "../config";
import { fetchEdgeReadJson } from "../edgeRead";
import { SHORTS_LATEST_CACHE_TAG, shortsLatestCacheTags } from "../stockPageCache";

/** The home page's window (app/page.tsx). */
export const HOME_NEWS_REVALIDATE_SECONDS = 86400;
/** Articles read: enough to find six about the 100 most shorted. */
export const HOME_NEWS_READ_LIMIT = 100;
const NEWS_TIMEOUT_MS = 4000;

function newsClient() {
  return createClient(
    NewsService,
    createConnectTransport({
      fetch: serverFetchOutsideNextCache,
      baseUrl: SERVER_SHORTS_API_URL,
    }),
  );
}

async function readMarketNews(limit: number): Promise<GetStockNewsResponse> {
  const edge = await fetchEdgeReadJson<GetStockNewsResponse>(
    "/edge/v1/news/market",
    { limit },
    [SHORTS_LATEST_CACHE_TAG],
  );
  if (edge) return edge;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NEWS_TIMEOUT_MS);
  try {
    const response = await newsClient().getMarketNews(
      { limit, priceSensitiveOnly: false },
      { signal: controller.signal, timeoutMs: NEWS_TIMEOUT_MS },
    );
    return response as unknown as GetStockNewsResponse;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The newest market news articles as plain rows, held for the home page's
 * window under the shorts-latest tags (the sync's ping refreshes them; the
 * newsroom's publish ping names `/`). An empty or failed answer throws inside
 * the cache so it is never held; this function then answers null.
 */
export async function getHomeNewsArticles(
  limit = HOME_NEWS_READ_LIMIT,
): Promise<LooseNewsArticle[] | null> {
  try {
    return await unstable_cache(
      async () => {
        const response = await readMarketNews(limit);
        const articles = (response.articles ?? []).map((article) => ({
          id: article.id ?? "",
          headline: article.headline ?? "",
          url: article.url ?? "",
          source: article.source ?? "",
          // Timestamps arrive as protobuf or RFC 3339; keep a plain string.
          publishedAt: isoTimestampOf(article.publishedAt),
          stockCode: article.stockCode ?? "",
        }));
        if (articles.length === 0) throw new Error("GetMarketNews answered no articles");
        return articles;
      },
      ["home-market-news", String(limit), "v1"],
      { revalidate: HOME_NEWS_REVALIDATE_SECONDS, tags: shortsLatestCacheTags() },
    )();
  } catch (err) {
    console.warn("[home] market news unavailable:", err);
    return null;
  }
}
