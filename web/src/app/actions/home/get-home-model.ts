import { cache } from "react";
import { isCachedShortsDataStale } from "~/@/lib/cache-freshness";
import { getAllPosts } from "~/@/lib/api";
import { toHomeBlog } from "~/@/lib/home/blog";
import {
  HOME_PERIOD_1M,
  HOME_PERIOD_3M,
  HOME_RANKING_SIZE,
  type HomeFigures,
  type HomeModel,
  type HomeModelResult,
  type HomePart,
  type HomeReport,
  type HomeTreemapPeriod,
} from "~/@/lib/home/model";
import { buildMovers1m, largestRise } from "~/@/lib/home/movers";
import { selectNews } from "~/@/lib/home/news";
import {
  buildRanking,
  industryLookupFrom,
  mostShorted,
  readSeries,
  tenPlusCount,
} from "~/@/lib/home/ranking";
import {
  buildLeadPanel,
  identifyLead,
  toHomeReport,
  toReportRows,
} from "~/@/lib/home/report";
import { newestDate } from "~/@/lib/home/series";
import { treemapPeriod } from "~/@/lib/home/treemap";
import { getVerifiedCompanyLogoUrls } from "../company-logo-availability";
import { getTopShortsData, getTopShortsSummaryDaily } from "../getTopShorts";
import { getMarketByDate } from "../market/getMarketByDate";
import { getHomeMarketMoves } from "../market-moves/getMarketMoves";
import { getEnhancedWeeklyReportData } from "../reports/getReportData";
import { readHomeSnapshot, saveHomeSnapshot } from "./last-good";
import { getHomeLeadPrices, getHomeLeadShorts } from "./lead";
import { getHomeNewsArticles } from "./news";
import { getHomeReportsList } from "./reports";

/**
 * Summary rows asked for to find each ranked stock's industry. More than 100:
 * the summary and the ranking filter the same view, and a little headroom
 * covers a stock the summary ranks just below the hundredth.
 */
const INDUSTRY_SUMMARY_LIMIT = 120;

/**
 * Everything the home page draws, read once per render.
 *
 * Every read registers the page's 86400 s window, held by tags: the
 * top-shorts reads (KV + edge + route policy, shorts-latest), the industry
 * summary (route policy, shorts-latest), the positions count
 * (`market-date:<asAt>`), the reports list (`reports-index`), the weekly
 * report (`report-<slug>`), the lead's series (its stock tags), the news
 * (shorts-latest) and the market moves (`market-moves:home`). Nothing here
 * registers a shorter window.
 *
 * Reads that fail leave their part null; none throws. When the ranking itself
 * cannot be read, the ASIC parts come from the last-good snapshot and say so.
 * `status.cacheable` is false whenever the essentials (asAt and the ranking)
 * are missing, saved or stale: the page then awaits `bailOnEmptyRender()` so
 * the degraded render is retried within a minute.
 *
 * Order: one parallel wave (ranking 3M and 1M, industries, reports list,
 * news, market moves), then the positions count, the logos and the weekly
 * report, then the lead's two series. The longest chain is three reads.
 */
export const getHomeModel = cache(async (): Promise<HomeModelResult> => {
  const timings: Record<string, number> = {};
  const timed = <T>(name: string, read: () => Promise<T>): Promise<T> => {
    const started = Date.now();
    return read().finally(() => {
      timings[name] = Date.now() - started;
    });
  };
  const missing = new Set<HomePart>();

  const [top3m, top1m, summary, reportsList, newsArticles, marketMoves] = await Promise.all([
    timed("ranking3m", () => getTopShortsData("3m", HOME_RANKING_SIZE, 0).catch(() => undefined)),
    timed("ranking1m", () => getTopShortsData("1m", HOME_RANKING_SIZE, 0).catch(() => undefined)),
    timed("industries", () =>
      getTopShortsSummaryDaily(INDUSTRY_SUMMARY_LIMIT).catch(() => undefined),
    ),
    timed("reports", () => getHomeReportsList()),
    timed("news", () => getHomeNewsArticles()),
    timed("marketMoves", () => getHomeMarketMoves()),
  ]);

  const industries = summary?.timeSeries?.length ? industryLookupFrom(summary.timeSeries) : null;
  if (!industries || industries.size === 0) missing.add("industries");

  const rankedCodes = readSeries(top3m?.timeSeries)
    .series.slice(0, HOME_RANKING_SIZE)
    .map((item) => item.code);
  const newsCodes = (newsArticles ?? [])
    .map((article) => article.stockCode?.trim().toUpperCase() ?? "")
    .filter(Boolean);
  const freshAsAt = newestDate(readSeries(top3m?.timeSeries).series.slice(0, HOME_RANKING_SIZE));
  const weeklySlug = reportsList?.weekly?.slug;

  const [logos, positions, weekly] = await Promise.all([
    timed("logos", () =>
      getVerifiedCompanyLogoUrls([...new Set([...rankedCodes, ...newsCodes])]).catch(
        () => new Map<string, string>(),
      ),
    ),
    timed("positions", async () =>
      freshAsAt ? getMarketByDate(freshAsAt, 1, 0).catch(() => undefined) : undefined,
    ),
    timed("weeklyReport", async () =>
      weeklySlug ? getEnhancedWeeklyReportData(weeklySlug) : null,
    ),
  ]);
  if (rankedCodes.length > 0 && logos.size === 0) missing.add("logos");

  // The ranking and everything drawn from it.
  const built = buildRanking(top3m?.timeSeries, {
    period: HOME_PERIOD_3M,
    periodLabel: "the 3 months",
    limit: HOME_RANKING_SIZE,
    industries,
    logos,
  });
  const stale = built ? isCachedShortsDataStale(top3m?.timeSeries) : false;

  let asAt: string | null = null;
  let figures: HomeFigures = {
    mostShorted: null,
    tenPlusCount: null,
    positionsReported: null,
    largestRise1m: null,
  };
  let ranking: HomeModel["ranking"] = null;
  let movers1m: HomeModel["movers1m"] = null;
  let treemap: HomeTreemapPeriod[] | null = null;
  let fromLastGood = false;

  if (built) {
    ranking = built.ranking;
    asAt = ranking.to;
    movers1m = buildMovers1m(ranking.rows, top1m?.timeSeries, asAt, { industries, logos });
    if (!movers1m) missing.add("movers1m");
    const positionsCount = positions?.totalCount;
    const positionsDate = positions?.date;
    const positionsReported =
      typeof positionsCount === "number" &&
      Number.isFinite(positionsCount) &&
      positionsCount > 0 &&
      (!positionsDate || positionsDate === asAt)
        ? { count: positionsCount, date: asAt }
        : null;
    if (!positionsReported) missing.add("positionsReported");
    figures = {
      mostShorted: mostShorted(ranking.rows, asAt),
      tenPlusCount: tenPlusCount(ranking.rows, asAt),
      positionsReported,
      largestRise1m: largestRise(movers1m),
    };
    if (industries && industries.size > 0) {
      treemap = [
        ...(movers1m
          ? [treemapPeriod(HOME_PERIOD_1M, movers1m.rows, movers1m.from, movers1m.to)]
          : []),
        treemapPeriod(HOME_PERIOD_3M, ranking.rows, ranking.from, ranking.to),
      ];
    }
    if (!stale && movers1m && treemap && figures.mostShorted) {
      saveHomeSnapshot({ asAt, figures, ranking, movers1m, treemap });
    }
  } else {
    missing.add("ranking");
    const saved = await timed("lastGood", () => readHomeSnapshot());
    if (saved) {
      fromLastGood = true;
      asAt = saved.asAt;
      figures = saved.figures;
      ranking = saved.ranking;
      movers1m = saved.movers1m;
      treemap = saved.treemap;
    }
  }

  // The weekly report and, when its text confirms one, its lead stock.
  let report: HomeReport | null = null;
  if (reportsList?.weekly) {
    report = toHomeReport(reportsList.weekly, weekly?.marketStats ?? null);
  }
  if (!report) missing.add("report");
  if (report && weekly) {
    const lead = identifyLead(
      { headline: report.title, summary: report.summary },
      weekly.risers ?? [],
      weekly.fallers ?? [],
    );
    if (lead) {
      const [shorts, bars] = await Promise.all([
        timed("leadShorts", () => getHomeLeadShorts(lead.mover.code)),
        timed("leadPrices", () => getHomeLeadPrices(lead.mover.code)),
      ]);
      const enteredTop10 = (weekly.topShorted ?? []).some(
        (row) => row.code === lead.mover.code && row.isNewEntrant,
      );
      report.lead =
        shorts && bars ? buildLeadPanel(lead, enteredTop10, report.date, shorts, bars) : null;
      if (!report.lead) missing.add("reportLead");
    }
  }

  const reports = reportsList ? toReportRows(reportsList.weekly, reportsList.monthly) : null;
  if (!reports) missing.add("reports");

  const rankingCodes = new Set((ranking?.rows ?? []).map((row) => row.code));
  const news = newsArticles ? selectNews(newsArticles, rankingCodes, { logos }) : null;
  if (!news) missing.add("news");

  let blog: HomeModel["blog"] = [];
  try {
    blog = toHomeBlog(getAllPosts());
  } catch (err) {
    console.warn("[home] blog posts unavailable:", err);
  }

  const essentialsPresent = asAt !== null && ranking !== null && ranking.rows.length > 0;
  return {
    model: {
      asAt,
      figures,
      ranking,
      movers1m,
      treemap,
      report,
      reports,
      news,
      blog,
      marketMoves,
    },
    status: {
      essentialsPresent,
      fromLastGood,
      stale,
      cacheable: essentialsPresent && !fromLastGood && !stale,
      missing: [...missing],
      timings,
    },
  };
});
