/**
 * Which market news rows the home page shows. Pure.
 */
import { prettySource } from "~/@/components/news/citations";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { isLinkableStockCode } from "~/@/lib/stock-code";
import { HOME_NEWS_SIZE, type HomeNewsItem } from "./model";
import { isoDayOf } from "./series";
import { timestampToMs } from "~/@/lib/cache-freshness";

/** The loose shape of a NewsArticle from the Connect or the edge transport. */
export interface LooseNewsArticle {
  id?: string | null;
  headline?: string | null;
  url?: string | null;
  source?: string | null;
  publishedAt?: unknown;
  stockCode?: string | null;
}

/** The aggregator whose titles end " - <Publisher>". */
const AGGREGATOR_SOURCE = "googlenews";
const PUBLISHER_SUFFIX = /^(.+\S)\s+-\s+([^-]{2,60})$/;

/**
 * A headline as shown. Google News appends " - <Publisher>" to every title
 * and names itself as the source; for those, the publisher it appended is the
 * source and the title loses the suffix. Any other title is kept whole.
 */
export function splitAggregatorTitle(
  headline: string,
  rawSource: string,
): { title: string; publisher: string | null } {
  const title = headline.replace(/\s+/g, " ").trim();
  if (rawSource !== AGGREGATOR_SOURCE) return { title, publisher: null };
  const match = PUBLISHER_SUFFIX.exec(title);
  if (!match?.[1] || !match[2]) return { title, publisher: null };
  return { title: match[1].trim(), publisher: match[2].trim() };
}

interface Candidate {
  item: HomeNewsItem;
  ms: number | null;
}

function newestFirst(a: Candidate, b: Candidate): number {
  if (a.ms === null && b.ms === null) return 0;
  if (a.ms === null) return 1;
  if (b.ms === null) return -1;
  return b.ms - a.ms;
}

/**
 * Up to `limit` news rows, newest first, preferring articles about a stock in
 * the ranking: those fill the list first, and the newest of the rest fill what
 * they leave. An article without a headline or a safe http(s) link is left
 * out, and so is a second copy of a link or a headline. A code is kept only
 * when it is linkable (3-4 characters, not an English word); `inRanking` says
 * whether it is one of the ranking's stocks. An empty source is null, never
 * the word "Source"; a missing date is null, never the render time.
 */
export function selectNews(
  articles: readonly (LooseNewsArticle | null | undefined)[] | null | undefined,
  rankingCodes: ReadonlySet<string>,
  options: { limit?: number; logos?: ReadonlyMap<string, string> | null } = {},
): HomeNewsItem[] {
  const limit = options.limit ?? HOME_NEWS_SIZE;
  const seenHrefs = new Set<string>();
  const seenTitles = new Set<string>();
  const preferred: Candidate[] = [];
  const rest: Candidate[] = [];
  for (const article of articles ?? []) {
    const rawSource = article?.source?.trim() ?? "";
    const headline = splitAggregatorTitle(article?.headline ?? "", rawSource);
    const title = headline.title;
    const href = safeExternalHref(article?.url);
    if (!article || !title || !href) continue;
    const titleKey = title.toLowerCase();
    if (seenHrefs.has(href) || seenTitles.has(titleKey)) continue;
    seenHrefs.add(href);
    seenTitles.add(titleKey);

    const rawCode = article.stockCode?.trim().toUpperCase() ?? "";
    const code = isLinkableStockCode(rawCode) ? rawCode : null;
    const inRanking = code !== null && rankingCodes.has(code);
    const candidate: Candidate = {
      item: {
        id: article.id?.trim() ? article.id.trim() : href,
        title,
        href,
        code,
        inRanking,
        logoSrc: code ? (options.logos?.get(code) ?? null) : null,
        source: headline.publisher ?? (rawSource ? prettySource(rawSource, false) : null),
        date: isoDayOf(article.publishedAt),
      },
      ms: timestampToMs(article.publishedAt),
    };
    (inRanking ? preferred : rest).push(candidate);
  }
  preferred.sort(newestFirst);
  rest.sort(newestFirst);
  const chosen = [...preferred.slice(0, limit), ...rest].slice(0, limit);
  return chosen.sort(newestFirst).map((candidate) => candidate.item);
}
