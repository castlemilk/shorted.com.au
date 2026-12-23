/**
 * The typed model of everything the home page draws.
 *
 * Built once on the server (`getHomeModel` in `app/actions/home`) from the
 * reads listed in each part's comment, then handed to the page. Every figure a
 * source did not supply is `null`, never 0: a part whose read failed is `null`
 * as a whole, and a figure inside a part that could not be computed is `null`
 * with a note. Dates are ISO calendar days (YYYY-MM-DD), the ASIC report date a
 * figure belongs to, read in Sydney time.
 *
 * Plain JSON throughout (no protobuf, no bigint, no Date), so the model can be
 * passed to a client island or saved as a last-good snapshot as it is.
 */
import type { MarketMoveView } from "~/@/lib/market-moves/view";
import type { ShortPeriod, ShortRow, ShortRowGroup } from "~/@/lib/shorts/rows";

/** The two periods the home page reads. */
export const HOME_PERIOD_3M: ShortPeriod = { key: "3m", label: "3M" };
export const HOME_PERIOD_1M: ShortPeriod = { key: "1m", label: "1M" };

/** Rows in the ranking: the 100 most shorted. */
export const HOME_RANKING_SIZE = 100;
/** Most points a ranking series holds (the API thins a list series to 60). */
export const HOME_SERIES_MAX_POINTS = 60;
/** Rows in each movers table. */
export const HOME_MOVERS_SIZE = 5;
/** News rows. */
export const HOME_NEWS_SIZE = 6;
/** Blog rows. */
export const HOME_BLOG_SIZE = 3;
/** The "10% or more" threshold, in percent of issued capital. */
export const HOME_TEN_PLUS_THRESHOLD = 10;

/** "Stocks at 10% or more short", counted over the rows dated `asAt`. */
export interface HomeTenPlusFigure {
  /** Rows at or above the threshold. */
  count: number;
  /** Rows the count was taken over: the ranking's rows dated `asAt`. */
  of: number;
  /** Ranking rows left out because their newest figure is older than `asAt`. */
  excluded: number;
  threshold: number;
  /** The wording the figure must carry, e.g. "10% or more short". */
  label: string;
}

/** Every position in one ASIC report, ETFs included. */
export interface HomePositionsFigure {
  count: number;
  /** The report date the count is for (equal to `asAt`). */
  date: string;
}

/** The largest one-month rise among the ranking, with the dates it spans. */
export interface HomeRiseFigure {
  /** The row, with `change` the one-month change in percentage points. */
  row: ShortRow;
  from: string;
  to: string;
}

export interface HomeFigures {
  /** The first ranking row dated `asAt`. Null when no row is. */
  mostShorted: ShortRow | null;
  tenPlusCount: HomeTenPlusFigure | null;
  /** GetMarketByDate(asAt).totalCount; null when that read failed. */
  positionsReported: HomePositionsFigure | null;
  /** Null when the one-month read failed or no row rose. */
  largestRise1m: HomeRiseFigure | null;
}

/** The 100 most shorted over three months (GetTopShorts 3M, 100). */
export interface HomeRanking {
  period: ShortPeriod;
  /** Ranked rows, rank = index + 1. `change` is the 3-month change. */
  rows: ShortRow[];
  /** The shared date axis every row's `series` is aligned to. */
  dates: string[];
  /** First session of the period's comparison (the change's `from`). */
  from: string;
  /** The page's report date (the change's `to`). */
  to: string;
  /** Rows in the ranking (100 unless the API returned fewer). */
  total: number;
  /** Rows the API returned that carried no dated point and were left out. */
  dropped: number;
}

/** Biggest one-month moves among the ranking (GetTopShorts 1M, 100). */
export interface HomeMovers {
  period: ShortPeriod;
  from: string;
  to: string;
  /** The 1M series' date axis; `rises` and `falls` carry series on it. */
  dates: string[];
  /** Up to five rows that rose most, largest first. `change` is the 1-month change. */
  rises: ShortRow[];
  /** Up to five rows that fell most, largest fall first. */
  falls: ShortRow[];
  /**
   * Every ranking row in rank order with its 1-month change (or null and a
   * note), for the table's one-month column and the 1M treemap. `series` is
   * null on these rows.
   */
  rows: ShortRow[];
}

/** One period of the industry treemap. */
export interface HomeTreemapPeriod {
  period: ShortPeriod;
  /** The dates the colour's change is measured between. */
  from: string;
  to: string;
  groups: ShortRowGroup[];
  /** Rows drawn (in a group). */
  drawn: number;
  /** Ranking rows with no industry on record, left out of the treemap. */
  ungrouped: number;
}

/** The stock a weekly report leads with, as its own movers and text confirm. */
export interface HomeReportLead {
  code: string;
  name: string;
  /** One date axis for the three series below (3 months). */
  dates: string[];
  /** Closing price; null where there was no close. */
  price: (number | null)[];
  /** Short interest, percent; null where no position was reported. */
  short: (number | null)[];
  /** Shares traded; null where there was no close. */
  volume: (number | null)[];
  /** The report's own figures for this stock. */
  mover: {
    kind: "riser" | "faller";
    /** Short interest in the report's previous week, percent. */
    from: number;
    /** Short interest in the report's week, percent. */
    to: number;
    /** Percentage points, as the report gives it. */
    change: number;
    /** The report lists it as new to the top 10. */
    enteredTop10: boolean;
  };
  /** Reports since the report's date: the first and the newest. Null when none yet. */
  since: {
    first: { date: string; si: number };
    latest: { date: string; si: number };
  } | null;
}

/** The newest weekly report. */
export interface HomeReport {
  /** DB slug, e.g. "2026-W50". */
  slug: string;
  /** The report's headline. */
  title: string;
  href: string;
  /** e.g. "Weekly report, 2026-W50". */
  label: string;
  /** The report's date (its last trading day), ISO. */
  date: string;
  /** The report's summary with citation markers removed. */
  summary: string;
  /** Market-wide counts of stocks more and less shorted that week; null when the report has none. */
  counts: { more: number; less: number } | null;
  /** Null unless the lead stock is identified from the report's movers AND named in its text. */
  lead: HomeReportLead | null;
}

/** A row of the "Reports" list. */
export interface HomeReportRow {
  id: string;
  kind: "weekly" | "monthly";
  title: string;
  href: string;
  /** e.g. "Weekly · Week 50, 2026", "Monthly · November 2026". */
  meta: string;
  /** The report's date, ISO. */
  date: string;
}

/** A market news row. `href` is external. */
export interface HomeNewsItem {
  id: string;
  title: string;
  /** The article, an absolute http(s) URL. */
  href: string;
  /** The stock the article is about, when it carries a linkable code. */
  code: string | null;
  /** The code is one of the ranking's 100 (so it has a stock page). */
  inRanking: boolean;
  /** A logo URL known to resolve for `code`, or null (draw initials). */
  logoSrc: string | null;
  /** Publisher name; null when the article names none. */
  source: string | null;
  /** Sydney calendar day it was published; null when it carries no date. */
  date: string | null;
}

export interface HomeBlogPost {
  title: string;
  href: string;
  /** ISO calendar day. */
  date: string;
}

export interface HomeModel {
  /** The newest ASIC report date the page shows. Null when the ranking could not be read. */
  asAt: string | null;
  figures: HomeFigures;
  ranking: HomeRanking | null;
  movers1m: HomeMovers | null;
  /** 1M first when present, then 3M. Null when the ranking could not be read. */
  treemap: HomeTreemapPeriod[] | null;
  report: HomeReport | null;
  /** Newest weekly then newest monthly; null when the reports list could not be read. */
  reports: HomeReportRow[] | null;
  /** Null when the news read failed; [] when it answered nothing usable. */
  news: HomeNewsItem[] | null;
  blog: HomeBlogPost[];
  /** getHomeMarketMoves(), passed through ([] on failure). */
  marketMoves: MarketMoveView[];
}

/** The model's parts that can be missing. */
export type HomePart =
  | "ranking"
  | "movers1m"
  | "industries"
  | "positionsReported"
  | "report"
  | "reportLead"
  | "reports"
  | "news"
  | "logos";

export interface HomeModelStatus {
  /** `asAt` and `ranking` are present (fresh or saved). */
  essentialsPresent: boolean;
  /** The ASIC parts come from the saved last-good snapshot, not a fresh read. */
  fromLastGood: boolean;
  /** The fresh ranking's newest report is older than the cache's freshness bound. */
  stale: boolean;
  /**
   * The page may cache this render for its full window. False when the
   * essentials are missing, saved or stale: the page then calls
   * `bailOnEmptyRender()` so it is retried within a minute.
   */
  cacheable: boolean;
  /** Parts that are null (or degraded) in this render. */
  missing: HomePart[];
  /** Milliseconds each read took, for diagnosis. */
  timings: Record<string, number>;
}

export interface HomeModelResult {
  model: HomeModel;
  status: HomeModelStatus;
}
