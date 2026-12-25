import { siteConfig } from "~/@/config/site";
import { type TakeLike } from "~/@/components/news/masthead/shared";
import { type NewsCardArticle } from "~/@/components/news/news-card";
import { isValidStockCode } from "~/@/lib/stock-code";
import {
  buildApiUrl,
  getServerShortsApiUrl,
  serverFetchWithUserAgent,
} from "~/app/actions/config";

// This route is ISR, so its RPCs carry an explicit `next` option. Without one,
// serverFetchWithUserAgent sends a POST as no-store, which throws "Dynamic
// server usage" during regeneration and silently pins the page to a stale copy
// (same landmine as sitemap/feed). The option is applied to the route (300 s,
// tagged news-index), so each regeneration asks the API again and an empty
// answer is not held in the data cache.
const newsIndexFetch: typeof fetch = (input, init) =>
  serverFetchWithUserAgent(input, {
    ...init,
    next: { revalidate: 300, tags: ["news-index"] },
  } as RequestInit);

async function rpcJson<T>(rpc: string, body: unknown): Promise<T | undefined> {
  try {
    const resp = await newsIndexFetch(
      buildApiUrl(
        getServerShortsApiUrl(),
        `/shorts.v1alpha1.ShortedStocksService/${rpc}`,
      ),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Connect-Protocol-Version": "1",
        },
        body: JSON.stringify(body),
      },
    );
    if (!resp.ok) return undefined;
    return (await resp.json()) as T;
  } catch {
    return undefined;
  }
}

// Connect JSON encoding of an editorial take (Timestamps are RFC3339 strings
// on this path, unlike the protobuf-es client's bigint seconds).
interface TakeJson {
  id?: string;
  slug?: string;
  headline?: string;
  standfirst?: string;
  byline?: string;
  sentiment?: string;
  stockCode?: string;
  heroImageUrl?: string;
  heroCaption?: string;
  heroCredit?: string;
  publishedAt?: string;
}

const toTakeLike = (t: TakeJson): TakeLike | undefined => {
  if (!t.slug || !t.headline) return undefined;
  const ms = t.publishedAt ? Date.parse(t.publishedAt) : NaN;
  return {
    id: t.id ?? t.slug,
    slug: t.slug,
    headline: t.headline,
    standfirst: t.standfirst,
    byline: t.byline,
    sentiment: t.sentiment,
    stockCode: t.stockCode,
    heroImageUrl: t.heroImageUrl,
    heroCaption: t.heroCaption,
    heroCredit: t.heroCredit,
    publishedAt: Number.isNaN(ms)
      ? undefined
      : { seconds: Math.floor(ms / 1000) },
  };
};

interface ApiArticle {
  id: string;
  headline: string;
  url: string;
  source: string;
  publishedAt?: { seconds?: bigint | number } | string;
  sentiment?: string;
  summary?: string;
  imageUrl?: string;
  stockCode?: string;
  isPriceSensitive?: boolean;
  syndicationCount?: number;
  syndicatedSources?: string[];
}

const toIso = (ts: ApiArticle["publishedAt"]): string => {
  if (!ts) return new Date().toISOString();
  if (typeof ts === "string") return ts;
  const seconds =
    typeof ts.seconds === "bigint"
      ? Number(ts.seconds)
      : typeof ts.seconds === "number"
        ? ts.seconds
        : 0;
  if (!seconds) return new Date().toISOString();
  return new Date(seconds * 1000).toISOString();
};

const toCardArticle = (a: ApiArticle): NewsCardArticle => ({
  id: a.id,
  headline: a.headline,
  url: a.url,
  source: a.source,
  publishedAt: toIso(a.publishedAt),
  sentiment: a.sentiment,
  summary: a.summary,
  imageUrl: a.imageUrl,
  // Drop noise like NEW/BUY/HAS/GOLD that the aggregator misclassifies
  // as stock codes — keeps cards from linking to /shorts/<stop-word>.
  stockCode: isValidStockCode(a.stockCode) ? a.stockCode : undefined,
  isPriceSensitive: a.isPriceSensitive,
  syndicationCount: a.syndicationCount,
  syndicatedSources: a.syndicatedSources,
});

/** Format a Date as YYYY-MM-DD in the Australia/Sydney timezone. */
const sydneyYMD = (d: Date): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

const groupByDay = (articles: NewsCardArticle[]) => {
  const groups: Record<string, NewsCardArticle[]> = {};
  const todayYMD = sydneyYMD(new Date());
  const yesterdayYMD = sydneyYMD(new Date(Date.now() - 86400000));

  for (const article of articles) {
    const date = new Date(article.publishedAt);
    if (Number.isNaN(date.getTime())) continue;

    const articleYMD = sydneyYMD(date);
    let label: string;
    if (articleYMD === todayYMD) label = "Today";
    else if (articleYMD === yesterdayYMD) label = "Yesterday";
    else
      label = date.toLocaleDateString("en-AU", {
        timeZone: "Australia/Sydney",
        weekday: "long",
        day: "numeric",
        month: "long",
      });

    (groups[label] ??= []).push(article);
  }
  return groups;
};

/** Everything `/news` shows, for both looks of the page. */
export async function getNewsIndex() {
  const [response, takesResp] = await Promise.all([
    rpcJson<{ articles?: ApiArticle[] }>("GetMarketNews", {
      limit: 60,
      priceSensitiveOnly: false,
    }),
    // Pull a generous batch so the lead + dedupe-by-stock story stack
    // still fills even when one ticker dominates recent coverage.
    rpcJson<{ takes?: TakeJson[] }>("ListEditorialTakes", {
      limit: 24,
      offset: 0,
      stockCode: "",
    }),
  ]);
  const articles: NewsCardArticle[] = (response?.articles ?? []).map(
    toCardArticle,
  );

  // Lead story: the newest published Take. Secondary stack: the next
  // takes, deduped by stock code (newest take wins per ticker —
  // mirrors take-card-grid's approach). Untickered takes are kept
  // individually since they don't share a slot.
  const allTakes = (takesResp?.takes ?? [])
    .map(toTakeLike)
    .filter((t): t is TakeLike => t !== undefined);
  const leadTake = allTakes[0];
  const seenStocks = new Set<string>();
  if (leadTake) {
    const leadKey = (leadTake.stockCode ?? "").trim().toUpperCase();
    if (leadKey) seenStocks.add(leadKey);
  }
  const secondaryTakes: typeof allTakes = [];
  for (const t of allTakes.slice(1)) {
    const key = (t.stockCode ?? "").trim().toUpperCase();
    if (key) {
      if (seenStocks.has(key)) continue;
      seenStocks.add(key);
    }
    secondaryTakes.push(t);
    if (secondaryTakes.length >= 6) break;
  }

  // Graceful degradation: no takes → first news article becomes the hero.
  const [newsHero, ...rest] = articles;
  // Cap the wire at 30 articles and strip heavy fields WireList doesn't render.
  const wireArticles = (leadTake ? articles : rest)
    .slice(0, 30)
    .map(({ summary: _summary, imageUrl: _imageUrl, ...a }) => a);
  const grouped = groupByDay(wireArticles);

  // ItemList combining Shorted's canonical /news/[slug] editorial takes first,
  // followed by aggregated ASX wire stories. NewsArticle schema stays on the
  // individual /news/[slug] pages.
  const takeItems = allTakes.slice(0, 10).map((t) => ({
    url: `${siteConfig.url}/news/${t.slug}`,
    name: t.headline,
  }));
  const wireItems = articles.slice(0, 15).map((a) => ({
    url: a.url,
    name: a.headline,
  }));
  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Latest ASX News & Shorted Editorial Takes",
    itemListElement: [...takeItems, ...wireItems].map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: item.url,
      name: item.name,
    })),
  };

  return { leadTake, newsHero, secondaryTakes, grouped, itemList };
}
