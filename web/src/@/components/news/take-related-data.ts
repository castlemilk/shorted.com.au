import { bailOnEmptyRender } from "~/app/actions/config";
import { getStock } from "~/app/actions/getStock";
import { getStockNews } from "~/app/actions/getStockNews";
import { listEditorialTakes } from "~/app/actions/getEditorialTake";

/** `14 Dec`, or nothing for an article with no date. */
export function fmtDate(ts: { seconds?: bigint | number } | string | undefined): string {
  if (!ts) return "";
  if (typeof ts === "string") return new Date(ts).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
  const s = typeof ts.seconds === "bigint" ? Number(ts.seconds) : (ts.seconds ?? 0);
  if (!s) return "";
  return new Date(s * 1000).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}

/** The stock, its news and the other takes on it, for the end of a take in both looks. */
export async function loadTakeRelated(stockCode: string, excludeSlug: string) {
  // Three parallel fetches. Each soft-fails so a transient backend hiccup
  // doesn't blank the whole related section.
  const [stock, news, takes] = await Promise.all([
    getStock(stockCode).catch(() => undefined),
    getStockNews(stockCode, 6).catch(() => undefined),
    listEditorialTakes(10, 0, stockCode).catch(() => undefined),
  ]);
  // The take page is on-demand ISR (600 s), so a soft-failed read would be
  // cached for ten minutes as "Stock info unavailable", or as no news and no
  // other takes (and the page's NewsArticle names the company by its code: the
  // same cached stock read). Cap such a render at a minute. Only a failure
  // comes back undefined from the news and takes reads, which answer an empty
  // list; getStock also does for a code the API does not know, whose take
  // then regenerates every minute and caches nothing wrong.
  if (!stock || !news || !takes) await bailOnEmptyRender();

  const otherTakes = (takes?.takes ?? []).filter((t) => t.slug !== excludeSlug).slice(0, 4);
  const recentNews = news?.articles ?? [];

  return { stock, recentNews, otherTakes };
}
