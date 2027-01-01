import { getHomeMarketMoves } from "~/app/actions/market-moves/getMarketMoves";
import { getReportsList } from "~/app/actions/reports/getReportData";
import { getMarketNews } from "~/app/actions/getStockNews";
import { LatestList } from "~/@/components/uplift/home/latest-list";
import { getAllPosts } from "~/@/lib/api";
import { blogPostPath, toBlogCard } from "~/@/lib/blog/cards";
import { timestampToMs } from "~/@/lib/cache-freshness";
import { getNewsSourceConfig } from "~/@/lib/news-sources";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { isLinkableStockCode } from "~/@/lib/stock-code";
import { asxHeadline, cleanHeadline, latestRows, type LatestItem } from "~/@/lib/uplift/home-latest";
import type { HomeStock } from "~/@/lib/uplift/home-shorts";
import { splitTitle } from "~/@/lib/uplift/home-story";

/** Enough to find a story about a shorted company on a busy day. */
const NEWS_READ = 50;
const SYDNEY = "Australia/Sydney";

const sydneyDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: SYDNEY,
});
const sydneyTime = new Intl.DateTimeFormat("en-AU", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: SYDNEY,
});
const monthName = new Intl.DateTimeFormat("en-AU", { month: "long", timeZone: "UTC" });

/** Beside the questions, and across the page on a day without a story. */
const ROWS = { beside: 4, wide: 6 };

/** The companies the page ranks. */
type Ranked = ReadonlyMap<string, HomeStock>;

const company = (raw: string | null | undefined): Partial<LatestItem> =>
  isLinkableStockCode(raw) ? { code: raw.trim().toUpperCase() } : {};

async function news(ranked: Ranked): Promise<LatestItem[]> {
  const articles = (await getMarketNews(NEWS_READ).catch(() => undefined))?.articles ?? [];
  return articles.flatMap((article): LatestItem[] => {
    // A scraped address: only a plain web one becomes a link.
    const href = safeExternalHref(article.url);
    const published = timestampToMs(article.publishedAt);
    if (!href || published === null || !article.headline) return [];
    const source = getNewsSourceConfig(article.source).name || article.source;
    const about = company(article.stockCode);
    const title = cleanHeadline(article.headline, source);
    const asx = article.source === "asx";
    return [
      {
        key: article.id,
        kind: "News",
        day: sydneyDay.format(new Date(published)),
        title: asx ? asxHeadline(title, about.code && (ranked.get(about.code)?.name ?? about.code)) : title,
        href,
        external: true,
        from: asx ? "ASX announcement" : source ? `News from ${source}` : "News",
        ...(article.isPriceSensitive && { priceSensitive: true }),
        ...about,
      },
    ];
  });
}

/** What moved and why, as the market-moves workflow posts it. */
async function moves(): Promise<LatestItem[]> {
  return (await getHomeMarketMoves()).map((move) => ({
    key: move.moveKey,
    kind: "News",
    day: move.marketDate,
    title: move.headline,
    href: `/market-moves#move-${move.moveKey}`,
    from: "Market move",
    note: `${sydneyTime.format(new Date(move.observedAt)).toUpperCase()}. Not advice.`,
    move: true,
    ...company(move.stockCode),
  }));
}

const reportName = (type: string, slug: string) =>
  type === "monthly"
    ? `Monthly report, ${monthName.format(new Date(`${slug}-01T00:00:00Z`))}`
    : type === "yearly"
      ? `Yearly report, ${slug}`
      : "Weekly report";

async function reports(): Promise<LatestItem[]> {
  const list = (await getReportsList("", 8)).filter(({ headline, reportDate }) => headline && reportDate);
  return list.map(({ slug, reportType, headline, reportDate }) => ({
    key: `${reportType}-${slug}`,
    kind: "Reports",
    day: reportDate.slice(0, 10),
    title: splitTitle(headline).main,
    href: reportType === "weekly" ? weeklyReportPath(slug) : `/reports/${reportType}/${slug}`,
    from: reportName(reportType, slug),
  }));
}

/** All but the one that has a tile of its own. */
function articles(leaveOut: string | undefined): LatestItem[] {
  return getAllPosts()
    .filter(({ slug }) => blogPostPath(slug) !== leaveOut)
    .slice(0, ROWS.wide)
    .map(toBlogCard)
    .map((card) => ({
      key: card.slug,
      kind: "Articles",
      day: /^\d{4}-\d{2}-\d{2}$/.test(card.date) ? card.date : sydneyDay.format(new Date(card.date)),
      title: splitTitle(card.title).main,
      href: blogPostPath(card.slug),
      from: `${card.category.slug === "guides" ? "Guide" : "Article"} by ${card.author.name}`,
    }));
}

/** News, reports and articles as one dated list. A read that fails leaves its own rows out. */
export async function TheLatest({
  stocks,
  story,
}: {
  stocks: readonly HomeStock[];
  /** The address of the page's story, or none. */
  story: string | undefined;
}) {
  const ranked: Ranked = new Map(stocks.map((stock) => [stock.code, stock]));
  const [stories, moved, written] = await Promise.all([news(ranked), moves(), reports()]);
  const today = sydneyDay.format(new Date());
  const rows = latestRows(
    [...moved, ...stories, ...written, ...articles(story)],
    new Set(ranked.keys()),
    today,
    story ? ROWS.beside : ROWS.wide,
  );
  return <LatestList rows={rows} wide={!story} />;
}
