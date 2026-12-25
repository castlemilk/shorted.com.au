/**
 * Per-section sitemap builders.
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * `/sitemap.xml` used to be ONE flat urlset of ~8.7k URLs that took ~6.9s to
 * generate: housing was 62% of it, so the ASX cluster (the pages that actually
 * change every day with the ASIC sync) had no independent recrawl signal, and
 * a single slow housing RPC delayed the whole document. It is now a
 * sitemapindex over six children (see SITEMAP_CHILDREN in ./sitemap-xml), and
 * each child fetches ONLY the data its own section needs.
 *
 * RENDERING SEMANTICS, DO NOT "OPTIMISE" THIS TO ISR
 * ---------------------------------------------------
 * Every child route that fetches data is `force-dynamic`. The build runs with
 * SKIP_STATIC_GENERATION=1, so a prerender only ever contains the 20-stock
 * fallback, with ISR that degenerate copy would serve for up to an hour after
 * EVERY deploy (GSC "discovered - not indexed" regression, July 2026).
 * Freshness is an hour, shared. The top-shorts list (sitemap-shorts) and the
 * industry tree (sitemap-core) are each one shared entry for an hour
 * (sharedRead, actions/shared-read.ts), so a sitemap request does not call the
 * API again within it. An empty or failed answer throws, so it is never held.
 * A CDN in front of the route can still hold a sitemap response for its
 * s-maxage (sitemapResponse), including the fallback list served while the API
 * is down; the origin stores none.
 *
 * LASTMOD POLICY
 * --------------
 * Before August 2026 a single `latestDataDate` constant (the newest ASIC data
 * date) was stamped on nearly every URL, housing, economy, politicians,
 * directory, everything, so every lastmod in the document was byte-identical
 * and carried zero information. Google discards lastmod wholesale when it
 * looks like a build constant. The rule now:
 *
 *   - ASIC-derived pages (stocks, /top, /statistics, /scans, /industry,
 *     /directory, /market, /screener, insider-trading) -> latestDataDate.
 *   - Pages with their own real date (market snapshots, reports, blog posts,
 *     editorial takes, priced suburbs, institutions' latest notices) -> THAT
 *     date; /ownership -> the newest notice read (the ownership data's asOf).
 *   - Hub pages over a collection -> newest member's date.
 *   - Everything else (static marketing, economy, politicians, unpriced
 *     suburbs, calculators, /price-drops) -> NO lastmod. Omitting is valid and
 *     strictly better than fabricating.
 */

import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { siteConfig } from "~/@/config/site";
import { getAllPosts } from "~/@/lib/api";
import {
  AUSTRALIAN_INVESTORS,
  AUSTRALIAN_INVESTORS_PATH,
  TRACKED_ISSUERS,
  investorHref,
} from "~/@/lib/ownership/australian-investors";
import { TRADERS, TRADERS_PATH, traderHref } from "~/@/lib/ownership/traders";
import { fundHref } from "~/@/lib/ownership/kinds";
import {
  BLOG_CATEGORY_SLUGS,
  blogCategoryPath,
  resolveCategory,
} from "~/@/lib/blog/categories";
import { HousingService } from "~/gen/shorts/v1alpha1/housing_pb";
import { MarketService } from "~/gen/shorts/v1alpha1/market_pb";
import { NewsService } from "~/gen/shorts/v1alpha1/news_pb";
import { getIndexableTermSlugs } from "~/@/data/glossary-terms";
import { getHousingStateSlugs } from "~/app/actions/getHousingSitemap";
import {
  buildApiUrl,
  getServerShortsApiUrl,
  serverFetchOutsideNextCache,
  serverFetchWithUserAgent,
  skipForBuild,
} from "~/app/actions/config";
import { sharedRead } from "~/app/actions/shared-read";
import { getReportsList } from "~/app/actions/reports/getReportData";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import { SCAN_SLUGS } from "~/@/lib/scans/registry";
import { THEME_SLUGS } from "~/@/lib/themes/registry";
import { STRATEGY_SLUGS } from "~/@/lib/strategies/registry";
import { enabledStrategyTabs } from "~/@/lib/strategies/strategy-tabs";
import { isIndexableBacktest } from "~/@/lib/strategies/backtest-windows";
import { getStrategyEvidence } from "~/app/actions/strategies/getStrategyEvidence";
import {
  HOUSING_RANKINGS,
  HOUSING_RANKING_SLUGS,
} from "~/@/lib/housing-rankings/registry";
import { CAPITALS } from "~/@/lib/housing/capitals";
import { STATE_SLUGS } from "~/@/lib/economy/map-metrics";
import { PUBLISHED_ECONOMY_TOPIC_PAIRS } from "~/@/lib/economy/topics";
import { isStockIndexable } from "~/@/lib/seo/stock-indexability";
import { STOCK_TABS, type StockTabId } from "~/@/lib/stocks/stock-tabs";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { createSlug } from "~/@/lib/industry-slug";
import { ALL_STATES, stateSlug, suburbSlug } from "~/@/lib/housing/states";
import { isSuburbSitemapEligible } from "~/@/lib/seo/suburb-indexability";
import { institutionIsIndexable } from "~/@/lib/ownership/indexability";
import { REGISTER_CODE_PATTERN, registerHref } from "~/@/lib/ownership/kinds";
import { registerIsIndexable } from "~/@/lib/ownership/register-indexability";
import { dedupeEntries, newestLastMod, type SitemapEntry } from "~/@/lib/seo/sitemap-xml";
import { timestampToDate } from "~/@/lib/housing/drops-freshness";

const baseUrl = siteConfig.url;
const API_URL = getServerShortsApiUrl();

// The two plain-JSON reads below each hold one good answer for an hour in a
// shared entry (sharedRead). They use serverFetchOutsideNextCache, so Next's
// fetch cache holds nothing and the entry is the only cache.
const SITEMAP_READ_REVALIDATE_SECONDS = 3600;

// GetTopShorts (summary) for getAllStockCodes. A failed or empty answer throws,
// so it is not held.
function topShortsShared(): Promise<TopShortsResponse> {
  return sharedRead(
    ["sitemap-top-shorts", "1y", "1000", "0", "summary", "v1"],
    SITEMAP_READ_REVALIDATE_SECONDS,
    async () => {
      const response = await serverFetchOutsideNextCache(
        buildApiUrl(
          API_URL,
          "/shorts.v1alpha1.ShortedStocksService/GetTopShorts",
        ),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            "User-Agent": "shorted-sitemap/1.0 (+https://shorted.com.au)",
          },
          body: JSON.stringify({
            period: "1y",
            limit: 1000,
            offset: 0,
            summaryOnly: true,
          }),
        },
      );
      if (!response.ok) {
        throw new Error(
          `Sitemap GetTopShorts: API returned ${response.status}`,
        );
      }
      const data = (await response.json()) as TopShortsResponse;
      if (!data.timeSeries?.length) {
        throw new Error("Sitemap GetTopShorts: API returned no time series");
      }
      return data;
    },
  );
}

// GetIndustryTreeMap (max, 50) for the industry pages in sitemap-core. A failed
// or empty answer throws, so it is not held.
function industryTreeMapShared(): Promise<{
  stocks?: Array<{ industry?: string }>;
}> {
  return sharedRead(
    ["sitemap-industry-treemap", "max", "50", "0", "v1"],
    SITEMAP_READ_REVALIDATE_SECONDS,
    async () => {
      const response = await serverFetchOutsideNextCache(
        buildApiUrl(
          API_URL,
          "/shorts.v1alpha1.ShortedStocksService/GetIndustryTreeMap",
        ),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
          },
          body: JSON.stringify({ period: "max", limit: 50, viewMode: 0 }),
        },
      );
      if (!response.ok) {
        throw new Error(
          `Sitemap GetIndustryTreeMap: API returned ${response.status}`,
        );
      }
      const treemap = (await response.json()) as {
        stocks?: Array<{ industry?: string }>;
      };
      if (!treemap.stocks?.length) {
        throw new Error(
          "Sitemap GetIndustryTreeMap: API returned no industry rows",
        );
      }
      return treemap;
    },
  );
}

// One connect client factory per render. Uses the plain fetch, with no `next`
// option, so nothing is stored.
function connectTransport() {
  return createConnectTransport({
    fetch: serverFetchWithUserAgent,
    baseUrl: API_URL,
  });
}

// Educational articles for the sitemap. Must cover every slug in articlesData
// (web/src/app/learn/[slug]/page.tsx), three real pages had silently drifted
// out of this list (asic-short-selling-regulations, how-to-view-asic-short-
// positions, covered-short-selling-australia).
const learnArticles = [
  "what-is-short-selling",
  "understanding-t4-delay",
  "how-to-read-short-interest",
  "short-squeeze-mechanics",
  "risk-management-shorted-stocks",
  "sector-analysis-short-selling",
  "building-a-watchlist",
  "asx-short-selling-history",
  "securities-lending-explained",
  "short-selling-vs-put-options",
  "reading-short-interest-changes",
  "asic-short-selling-regulations",
  "how-to-view-asic-short-positions",
  "covered-short-selling-australia",
  "how-to-short-the-asx",
  "shorting-australian-banking-stocks",
  "asx-short-interest-trackers-compared",
];

// Mirrors Object.keys(CLIENT_GUIDES) in
// web/src/app/docs/api/clients/[language]/page.tsx. Hardcoded rather than
// imported so the sitemap never pulls a React page module into a route handler.
const API_CLIENT_LANGUAGES = [
  "curl",
  "javascript",
  "python",
  "typescript",
  "go",
  "java",
];

// Which stock tabs get a sitemap URL for every qualified code. ONE decision per
// tab id, so a tab added to STOCK_TABS does not compile until someone makes it,
// and the segment strings come from the registry (stock-tabs.ts), never from a
// copy kept here.
const STOCK_TAB_IN_SITEMAP: Record<StockTabId, boolean> = {
  // The stock's own URL, listed above as /shorts/<code>.
  overview: false,
  "short-interest": true,
  // Most stocks read "not a candidate" on every strategy, which would read as
  // thin content; reached through the tab bar, the Overview strip and /strategies.
  strategy: false,
  financials: true,
  company: true,
  // Reached via the stock tab bar; many stocks have 0 articles and self-noindex,
  // so omitting unverified per-code `/news` URLs prevents sitemap/index bloat.
  news: false,
  // noindex: its list is client-rendered.
  community: false,
};
const STOCK_TAB_SEGMENTS = STOCK_TABS.filter(
  (tab) => tab.segment !== "" && STOCK_TAB_IN_SITEMAP[tab.id],
).map((tab) => tab.segment);

// Cap on stock URLs. The indexability gate (see stock-indexability) keeps the
// set to enriched / genuinely-shorted stocks (~1k) which is well under this
// cap; the equities-only MV filter (migration 000043) excludes ETFs/bonds.
const SITEMAP_MAX_STOCKS = 1000;

// Comparison pages seeded from the most-shorted list. /compare/[pair] renders
// ANY pair whose two codes both resolve via getStockOrNotFound, so seeding from
// the qualified (already-indexable) stock list can never advertise a 404. The
// cap was 30; 80 keeps the co-shorted cluster (top-20 x top-20) meaningfully
// covered without unbounded index bloat.
const SITEMAP_MAX_COMPARE_PAIRS = 80;

// Popular stock codes as fallback when the API is unavailable.
const FALLBACK_STOCK_CODES = [
  "CBA", "BHP", "CSL", "NAB", "WBC", "ANZ", "WES", "MQG", "WOW", "TLS",
  "RIO", "FMG", "GMG", "TCL", "WDS", "NCM", "ALL", "COL", "REA", "QBE",
];

interface TopShortsResponse {
  // In summary mode (summaryOnly=true), the API returns `latestShortPosition`
  // populated with `current_percent` from mv_top_shorts (sorted DESC) plus the
  // company `name` and `industry`.
  timeSeries: Array<{
    productCode?: string;
    name?: string;
    latestShortPosition?: number;
    industry?: string;
  }>;
}

/**
 * Fetch all stock codes from the API for the sitemap.
 * Uses direct fetch to avoid protobuf-es SSR initialization issues.
 * Falls back to popular stock codes if the API is unavailable.
 */
async function getAllStockCodes(): Promise<string[]> {
  if (skipForBuild()) {
    return FALLBACK_STOCK_CODES;
  }

  try {
    // topShortsShared sends the Connect protocol and UA headers: the Cloudflare
    // WAF 403s bare server-side fetches to api.shorted.com.au (see CLAUDE.md /
    // mcp-server), which would otherwise silently fall back to FALLBACK_STOCK_CODES.
    const data = await topShortsShared();

    // Only list URLs the page itself indexes (see stock-indexability): named
    // stocks at/above the shared short-interest floor and with a code the
    // /shorts/[code] route serves (1-4 alnum, longer codes like govt bonds
    // GSB*, warrants XCLW*, preference shares GSBW30/BENPH/MQGPD 404). This
    // guarantees the sitemap never advertises a noindexed URL.
    const qualified = (data.timeSeries || [])
      .filter((ts) =>
        isStockIndexable({
          code: ts.productCode ?? "",
          name: ts.name,
          industry: ts.industry,
          percentShorted:
            typeof ts.latestShortPosition === "number"
              ? ts.latestShortPosition
              : 0,
        }),
      )
      .slice(0, SITEMAP_MAX_STOCKS)
      .map((ts) => ts.productCode!);

    return qualified.length > 0 ? [...new Set(qualified)] : FALLBACK_STOCK_CODES;
  } catch (error) {
    console.error("Failed to fetch stock codes for sitemap:", error);
    return FALLBACK_STOCK_CODES;
  }
}

/** Available ASIC report dates, newest first. */
async function getMarketDates(): Promise<string[]> {
  if (skipForBuild()) return [];
  try {
    const marketClient = createClient(MarketService, connectTransport());
    const response = await marketClient.getAvailableDates({ limit: 90, before: "" });
    return response.dates;
  } catch (error) {
    console.error("Failed to fetch market dates for sitemap:", error);
    return [];
  }
}

/**
 * The honest lastmod for every ASIC-derived page: the newest data date, NOT the
 * render time. `undefined` when the RPC fails, better no signal than a fake one.
 */
function latestDataDateOf(marketDates: string[]): string | undefined {
  const first = marketDates[0];
  return first ? new Date(`${first}T00:00:00Z`).toISOString() : undefined;
}

/* ------------------------------------------------------------------ core -- */

export async function buildCoreSitemap(): Promise<SitemapEntry[]> {
  const marketDates = await getMarketDates();
  const latestDataDate = latestDataDateOf(marketDates);
  // The Backtest tab is listed for a strategy only while its published run is
  // indexable (10.9). A failed evidence read lists none, never a guess.
  const evidence = await getStrategyEvidence().catch(() => null);
  const backtestSlugs = (evidence?.strategies ?? [])
    .filter((s) => isIndexableBacktest(s.state, s.windows))
    .map((s) => s.strategyId);

  // Static marketing/documentation pages: no reliable change signal, so no
  // lastModified (omitting is valid and better than a fabricated date).
  // NOTE: /developer is deliberately absent, it is an auth-gated dashboard
  // stub that renders a spinner for anonymous crawlers.
  const staticRoutes: SitemapEntry[] = [
    { url: baseUrl, lastModified: latestDataDate },
    { url: `${baseUrl}/about` },
    { url: `${baseUrl}/terms` },
    { url: `${baseUrl}/roadmap` },
    { url: `${baseUrl}/pricing` },
    { url: `${baseUrl}/features` },
    { url: `${baseUrl}/technology` },
    { url: `${baseUrl}/methodology` },
    { url: `${baseUrl}/disclaimer` },
    { url: `${baseUrl}/seasonality`, lastModified: latestDataDate },
    { url: `${baseUrl}/features/the-widow-maker`, lastModified: "2026-06-23" },
    // Economy: monthly collector cadence and no per-series date on this path,
    // so no lastmod rather than the ASIC date it used to (wrongly) carry.
    { url: `${baseUrl}/economy` },
    ...STATE_SLUGS.map((slug) => ({
      url: `${baseUrl}/economy/${slug}`,
    })),
    // Topic drill-downs share the registry's measured publication gate. Like
    // their hubs, they omit lastmod because no route-level source date exists.
    ...PUBLISHED_ECONOMY_TOPIC_PAIRS.map(({ state, topic }) => ({
      url: `${baseUrl}/economy/${state}/${topic}`,
    })),
    // Squeeze radar, "short squeeze asx" is a winnable SERP with weak incumbents.
    { url: `${baseUrl}/battlegrounds`, lastModified: latestDataDate },
    // ASX T+1 Daily Gross Short Sales, Appendix 4C/5B Cash Runway, Squeeze & Dilution radars.
    { url: `${baseUrl}/short-flow`, lastModified: latestDataDate },
    { url: `${baseUrl}/cash-runway`, lastModified: latestDataDate },
    { url: `${baseUrl}/squeeze-radar`, lastModified: latestDataDate },
    { url: `${baseUrl}/capital-raisings`, lastModified: latestDataDate },
    // Aggregate market statistics, the citable "$X.XB shorted" page.
    { url: `${baseUrl}/statistics`, lastModified: latestDataDate },
    { url: `${baseUrl}/top`, lastModified: latestDataDate },
    { url: `${baseUrl}/pulse`, lastModified: latestDataDate },
    { url: `${baseUrl}/pulse/divergence`, lastModified: latestDataDate },
    { url: `${baseUrl}/pulse/digest`, lastModified: latestDataDate },
    { url: `${baseUrl}/calculators` },
    { url: `${baseUrl}/calculators/short-squeeze` },
    { url: `${baseUrl}/calculators/reverse-dcf` },
    { url: `${baseUrl}/calculators/portfolio-stress-test` },
    { url: `${baseUrl}/calculators/dislocation-matrix` },
    { url: `${baseUrl}/templates` },
    // Screener (query-param presets excluded, not indexable).
    { url: `${baseUrl}/screener`, lastModified: latestDataDate },
    // Fixed short-interest scans (slugs come from the registry, single source
    // of truth, no hand-list drift).
    { url: `${baseUrl}/scans`, lastModified: latestDataDate },
    ...SCAN_SLUGS.map((slug) => ({
      url: `${baseUrl}/scans/${slug}`,
      lastModified: latestDataDate,
    })),
    // Curated thematic baskets. Same rule as scans: ASIC-derived, so
    // latestDataDate, and the slugs come from the registry so there is no
    // hand-list to drift.
    { url: `${baseUrl}/themes`, lastModified: latestDataDate },
    ...THEME_SLUGS.map((slug) => ({
      url: `${baseUrl}/themes/${slug}`,
      lastModified: latestDataDate,
    })),
    // Stock picker: strategy slugs from the registry. NO lastmod: the picks
    // are driven by the daily PRICE sweep, whose date this builder does not
    // fetch, and stamping the ASIC date on them would be a fabricated signal.
    { url: `${baseUrl}/strategies` },
    { url: `${baseUrl}/strategies/short-backtest` },
    ...STRATEGY_SLUGS.map((slug) => ({ url: `${baseUrl}/strategies/${slug}` })),
    // A profile tab is listed only once its page ships (its registry flag).
    ...(enabledStrategyTabs().some((tab) => tab.id === "rules")
      ? STRATEGY_SLUGS.map((slug) => ({
          url: `${baseUrl}/strategies/${slug}/rules`,
        }))
      : []),
    ...(enabledStrategyTabs().some((tab) => tab.id === "backtest")
      ? backtestSlugs.map((slug) => ({
          url: `${baseUrl}/strategies/${slug}/backtest`,
        }))
      : []),
    { url: `${baseUrl}/strategies/changelog` },
    // /ownership lives in the ownership child, dated from its own data.
    // Open data hub + press kit, both citation surfaces we point journalists at.
    { url: `${baseUrl}/data`, lastModified: latestDataDate },
    { url: `${baseUrl}/press` },
    { url: `${baseUrl}/faq` },
    { url: `${baseUrl}/privacy` },
  ];

  // Blog posts carry their own publish date (or a declared revision date).
  const blogPosts = getAllPosts();
  const blogRoutes: SitemapEntry[] = blogPosts.map((post) => ({
    url: `${baseUrl}/blog/${post.slug}`,
    lastModified: post.updated ?? post.date,
  }));
  // The hub itself changes on every publish: newest member's date.
  const blogHubRoute: SitemapEntry = {
    url: `${baseUrl}/blog`,
    lastModified: newestLastMod(blogRoutes.map((r) => r.lastModified)),
  };
  // Category hubs (/blog/category/[slug]) carry the newest date of a post
  // filed under them; a category with no posts is not advertised.
  const blogCategoryRoutes: SitemapEntry[] = BLOG_CATEGORY_SLUGS.flatMap(
    (slug) => {
      const dates = blogPosts
        .filter((post) => resolveCategory(post).slug === slug)
        .map((post) => post.updated ?? post.date);
      if (dates.length === 0) return [];
      const newest = dates.reduce((a, b) =>
        new Date(b).getTime() > new Date(a).getTime() ? b : a,
      );
      return [
        { url: `${baseUrl}${blogCategoryPath(slug)}`, lastModified: newest },
      ];
    },
  );

  // Industry pages. Read directly (not via getAllIndustrySlugs) through the
  // shared treemap entry; slug rules use the canonical helper.
  let industrySlugs: string[] = [];
  if (!skipForBuild()) {
    try {
      const treemap = await industryTreeMapShared();
      const names = new Set<string>();
      for (const s of treemap.stocks ?? []) {
        names.add(industryLabel(s.industry) || "Other");
      }
      industrySlugs = [...names].map(createSlug);
    } catch (error) {
      console.error("Failed to fetch industry slugs for sitemap:", error);
    }
  }

  const industryRoutes: SitemapEntry[] = [
    { url: `${baseUrl}/industry-intelligence`, lastModified: latestDataDate },
    { url: `${baseUrl}/industry`, lastModified: latestDataDate },
    ...industrySlugs.map((slug) => ({
      url: `${baseUrl}/industry/${slug}`,
      lastModified: latestDataDate,
    })),
  ];

  // Glossary: static content, no lastmod. Only substantive multi-paragraph
  // terms belong in the sitemap; thin one-sentence stubs are noindexed.
  const glossaryRoutes: SitemapEntry[] = [
    { url: `${baseUrl}/glossary` },
    ...getIndexableTermSlugs().map((slug) => ({ url: `${baseUrl}/glossary/${slug}` })),
  ];

  const letters = "abcdefghijklmnopqrstuvwxyz".split("");
  const directoryRoutes: SitemapEntry[] = [
    { url: `${baseUrl}/directory`, lastModified: latestDataDate },
    ...letters.map((letter) => ({
      url: `${baseUrl}/directory/${letter}`,
      lastModified: latestDataDate,
    })),
  ];

  // Market snapshots: each dated snapshot was last modified on its OWN date
  // (historical data is immutable once published).
  const marketRoutes: SitemapEntry[] = [
    { url: `${baseUrl}/market`, lastModified: latestDataDate },
    // The market-moves feed changes whenever the workflow posts; no date it
    // can state, so no lastmod.
    { url: `${baseUrl}/market-moves` },
    ...marketDates.map((date) => ({
      url: `${baseUrl}/market/${date}`,
      lastModified: new Date(`${date}T00:00:00Z`).toISOString(),
    })),
  ];

  const learnRoutes: SitemapEntry[] = [
    { url: `${baseUrl}/learn` },
    ...learnArticles.map((slug) => ({ url: `${baseUrl}/learn/${slug}` })),
  ];

  // Authors hub + per-author profile pages, E-E-A-T signal (static).
  const { getAllAuthorSlugs } = await import("~/@/data/authors");
  const authorRoutes: SitemapEntry[] = [
    { url: `${baseUrl}/authors` },
    ...getAllAuthorSlugs().map((slug) => ({ url: `${baseUrl}/authors/${slug}` })),
  ];

  // Documentation for LLMs and developers: the /docs/api index and the client
  // guides. The per-endpoint pages (/docs/api/<method>--<path>, one per spec
  // operation) are deliberately NOT listed. They are reference stubs titled by
  // RPC name ("GetInstitution, Ownership API"); each names its own canonical,
  // and the sidebar on every docs page links all of them, so crawlers find them
  // without the sitemap. Listing them put 87 thin URLs in sitemap-core
  // (SEO review 2026-10-21), two of them parser artefacts
  // (/docs/api/servers--feed.xml).
  const docRoutes: SitemapEntry[] = [
    { url: `${baseUrl}/docs/llm-context` },
    { url: `${baseUrl}/docs/llm-context-raw` },
    { url: `${baseUrl}/docs/api-reference` },
    { url: `${baseUrl}/docs/api` },
    { url: `${baseUrl}/docs/discord` },
    { url: `${baseUrl}/docs/data-licence` },
    ...API_CLIENT_LANGUAGES.map((language) => ({
      url: `${baseUrl}/docs/api/clients/${language}`,
    })),
  ];

  // Shorted Take editorial pages (DB-backed). Called directly on the ISR-safe
  // client (the shared action's fetch throws in ISR context). Soft-fail so a
  // transient outage doesn't blank the section.
  let takeRoutes: SitemapEntry[] = [];
  if (!skipForBuild()) {
    try {
      const newsClient = createClient(NewsService, connectTransport());
      const takesResp = await newsClient.listEditorialTakes({
        limit: 200,
        offset: 0,
        stockCode: "",
      });
      takeRoutes = (takesResp?.takes ?? []).map((t) => ({
        url: `${baseUrl}/news/${t.slug}`,
        lastModified:
          t.publishedAt && typeof t.publishedAt.seconds === "bigint"
            ? new Date(Number(t.publishedAt.seconds) * 1000).toISOString()
            : undefined,
      }));
    } catch {
      // ignore, Take pages will appear in the next regeneration
    }
  }

  // The news hub's honest lastmod is its newest published take.
  const newsHub: SitemapEntry = {
    url: `${baseUrl}/news`,
    lastModified: newestLastMod(takeRoutes.map((t) => t.lastModified)),
  };

  return [
    ...staticRoutes,
    ...industryRoutes,
    ...glossaryRoutes,
    ...directoryRoutes,
    ...marketRoutes,
    ...learnRoutes,
    blogHubRoute,
    ...blogRoutes,
    ...blogCategoryRoutes,
    ...authorRoutes,
    ...docRoutes,
    newsHub,
    ...takeRoutes,
  ];
}

/* ---------------------------------------------------------------- shorts -- */

export async function buildShortsSitemap(): Promise<SitemapEntry[]> {
  const [marketDates, stockCodes] = await Promise.all([
    getMarketDates(),
    getAllStockCodes(),
  ]);
  const latestDataDate = latestDataDateOf(marketDates);

  // Canonical listing is /shorts; /stocks is not a canonical index.
  const stockRoutes: SitemapEntry[] = [
    { url: `${baseUrl}/shorts`, lastModified: latestDataDate },
    ...stockCodes.map((code) => ({
      url: `${baseUrl}/shorts/${code}`,
      lastModified: latestDataDate,
    })),
  ];

  // Per-stock tab pages share the qualified stockCodes list, so the tab trees
  // mirror the pruned stock list (no thin pages get indexed). The tabs listed
  // are STOCK_TAB_IN_SITEMAP's; Strategy and Community stay out and are reached
  // through the tab bar.
  //
  // The Short interest tab is noindex for a stock with no reported short
  // position (stockTabMetadata's noindexWhen), so its URL must not be listed
  // for one. None is: stockCodes comes from getAllStockCodes, which reads
  // GetTopShorts in summary mode, i.e. mv_top_shorts (or its fallback query),
  // and every row there has current_percent > 0. So the list is not narrowed
  // per tab. One edge stays on the safe side (the page noindexes): the view
  // takes the newest NON-zero reading of the last month, while the page reads
  // the stock's newest row of all, so a code whose newest row is a zero (if the
  // table holds one) can be listed while its tab is noindex, until it leaves
  // the view. Closing that needs a per-code read; it is not worth one.
  const stockTabRoutes: SitemapEntry[] = stockCodes.flatMap((code) =>
    STOCK_TAB_SEGMENTS.map((segment) => ({
      url: `${baseUrl}/shorts/${code}/${segment}`,
      lastModified: latestDataDate,
    })),
  );

  // Seed insider-trading URLs from the top 60 most-shorted stocks (matching the
  // `/insider-trading` hub) plus curated Australian-investor issuers, rather than
  // blindly listing ~1,000 tickers where hundreds have zero recorded trades.
  const insiderCodes = Array.from(
    new Set([...stockCodes.slice(0, 60), ...TRACKED_ISSUERS]),
  );
  const insiderRoutes: SitemapEntry[] = [
    { url: `${baseUrl}/insider-trading`, lastModified: latestDataDate },
    ...insiderCodes.map((code) => ({
      url: `${baseUrl}/insider-trading/${code}`,
      lastModified: latestDataDate,
    })),
  ];

  // Comparison pages seeded from curated blue-chip/sector peer pairs plus the
  // top-20 most shorted stocks, deduplicated in canonical alphabetical order so
  // we never advertise redirecting forms.
  const CURATED_COMPARE_PAIRS: ReadonlyArray<[string, string]> = [
    ["BHP", "RIO"],
    ["BHP", "FMG"],
    ["FMG", "RIO"],
    ["ANZ", "CBA"],
    ["CBA", "NAB"],
    ["CBA", "WBC"],
    ["NAB", "WBC"],
    ["ANZ", "WBC"],
    ["COL", "WOW"],
    ["STO", "WDS"],
    ["LTR", "PLS"],
    ["MIN", "PLS"],
    ["WTC", "XRO"],
    ["CSL", "RMD"],
    ["CBA", "MQG"],
    ["GMG", "SGP"],
    ["HVN", "JBH"],
    ["BOE", "PDN"],
    ["DYL", "PDN"],
    ["ARU", "LYC"],
    ["EVN", "NST"],
  ];
  const indexableCodeSet = new Set(stockCodes);
  const top20 = stockCodes.slice(0, 20);
  const comparePairs: SitemapEntry[] = [{ url: `${baseUrl}/compare` }];
  const seenPairs = new Set<string>();
  const addPair = (a: string, b: string) => {
    if (!indexableCodeSet.has(a) || !indexableCodeSet.has(b)) return;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const slug = `${lo}-vs-${hi}`;
    if (seenPairs.has(slug)) return;
    seenPairs.add(slug);
    comparePairs.push({
      url: `${baseUrl}/compare/${slug}`,
      lastModified: latestDataDate,
    });
  };
  for (const [a, b] of CURATED_COMPARE_PAIRS) {
    if (comparePairs.length > SITEMAP_MAX_COMPARE_PAIRS) break;
    addPair(a, b);
  }
  outer: for (let i = 0; i < top20.length; i++) {
    for (let j = i + 1; j < top20.length; j++) {
      if (comparePairs.length > SITEMAP_MAX_COMPARE_PAIRS) break outer;
      addPair(top20[i]!, top20[j]!);
    }
  }

  return [...stockRoutes, ...stockTabRoutes, ...insiderRoutes, ...comparePairs];
}

/* --------------------------------------------------------------- reports -- */

// Historical reports have fixed publish dates; derive lastmod from the slug so
// older reports don't churn their lastmod on every regeneration.
function weeklyLastMod(slug: string): string | undefined {
  // Supports "2026-W17" or "2026-17"
  const m = /^(\d{4})-W?(\d{1,2})$/.exec(slug);
  if (!m) return undefined;
  const year = parseInt(m[1]!, 10);
  const week = parseInt(m[2]!, 10);
  // ISO week 1 = the week containing Jan 4. Approximate to Monday of that week + 5 days (Saturday).
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const mondayWeek1 = new Date(jan4);
  mondayWeek1.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));
  const target = new Date(mondayWeek1);
  target.setUTCDate(mondayWeek1.getUTCDate() + (week - 1) * 7 + 5);
  return target.toISOString();
}

function monthlyLastMod(slug: string): string | undefined {
  const m = /^(\d{4})-(\d{1,2})$/.exec(slug);
  if (!m) return undefined;
  // First day of the following month
  return new Date(Date.UTC(parseInt(m[1]!, 10), parseInt(m[2]!, 10), 1)).toISOString();
}

function yearlyLastMod(slug: string): string | undefined {
  const m = /^(\d{4})$/.exec(slug);
  if (!m) return undefined;
  return new Date(Date.UTC(parseInt(m[1]!, 10) + 1, 0, 1)).toISOString();
}

export { weeklyLastMod, monthlyLastMod, yearlyLastMod };

/**
 * Published reports ONLY (ListReports, headline-gated in getReportsList).
 * Slugs used to be derived from the calendar (last 52 weeks), which advertised
 * URLs for weeks the generator never published, a sitemapped soft-404 whenever
 * the pipeline stalls (2026-W26..W28, July 2026). Requested PER TYPE: a
 * combined most-recent-first request hits the backend row cap and silently
 * truncates the oldest type as the archive grows. On RPC failure only the
 * /reports index is emitted: a transient regeneration without report URLs beats
 * advertising 404s.
 */
export async function buildReportsSitemap(): Promise<SitemapEntry[]> {
  let weekSlugs: string[] = [];
  let monthSlugs: string[] = [];
  let yearSlugs: string[] = [];
  try {
    if (!skipForBuild()) {
      const [weekly, monthly, yearly] = await Promise.all([
        getReportsList("weekly", 200),
        getReportsList("monthly", 100),
        getReportsList("yearly", 50),
      ]);
      weekSlugs = weekly.map((r) => r.slug);
      monthSlugs = monthly.map((r) => r.slug);
      yearSlugs = yearly.map((r) => r.slug);
    }
  } catch (error) {
    console.error("Failed to fetch report slugs for sitemap:", error);
  }

  const reports: SitemapEntry[] = [
    ...weekSlugs.map((slug) => ({
      // Canonical query-matching path; the ISO form 301s to it.
      url: `${baseUrl}${weeklyReportPath(slug)}`,
      lastModified: weeklyLastMod(slug),
    })),
    ...monthSlugs.map((slug) => ({
      url: `${baseUrl}/reports/monthly/${slug}`,
      lastModified: monthlyLastMod(slug),
    })),
    ...yearSlugs.map((slug) => ({
      url: `${baseUrl}/reports/yearly/${slug}`,
      lastModified: yearlyLastMod(slug),
    })),
  ];

  // The archive indexes change when the newest report lands, not on render.
  const index: SitemapEntry = {
    url: `${baseUrl}/reports`,
    lastModified: newestLastMod(reports.map((r) => r.lastModified)),
  };
  const weeklyIndex: SitemapEntry = {
    url: `${baseUrl}/reports/weekly`,
    lastModified: newestLastMod(
      weekSlugs.map((slug) => weeklyLastMod(slug)),
    ),
  };

  return [index, weeklyIndex, ...reports];
}

/* --------------------------------------------------------------- housing -- */

/**
 * State drilldowns + priced suburbs (thin pages excluded). Suburbs are fetched
 * on the ISR-safe client, states in PARALLEL (8 sequential RPCs through the
 * shared action previously helped blow the function time limit).
 *
 * lastmod comes from each suburb's own `latestPeriod` (the Valuer-General
 * period the median price is from), a real per-URL signal. Suburbs with no
 * price feed (QLD/WA/ACT/TAS/NT) get no lastmod rather than a borrowed one.
 */
export async function buildHousingSitemap(): Promise<SitemapEntry[]> {
  let housingStateSlugs: string[] = [];
  try {
    housingStateSlugs = await getHousingStateSlugs();
  } catch (e) {
    console.error("housing state slugs:", e);
  }

  type SuburbUrl = { state: string; suburb: string; lastModified?: string };
  const perStateEntries = new Map<string, SuburbUrl[]>();
  // /price-drops' lastmod is the refresh of the view its headline figures come
  // from (as_of, migration 000124), the same instant the page's Dataset
  // JSON-LD reports as dateModified. Unknown stays bare, never render time.
  let priceDropsLastMod: string | undefined;

  if (!skipForBuild()) {
    const housingClient = createClient(HousingService, connectTransport());
    const priceDropsAsOf = housingClient
      .getPriceDropsOverview({})
      .then((res) => timestampToDate(res.asOf)?.toISOString())
      .catch((e: unknown) => {
        console.error("price-drops as_of:", e);
        return undefined;
      });
    const perState = await Promise.all(
      ALL_STATES.map(async (st) => {
        try {
          const res = await housingClient.listStateSuburbs({
            stateCode: st,
            query: "",
            limit: 5000,
          });
          const urls = res.suburbs
            // ONE gate, shared with the page's robots meta, so the sitemap can
            // never advertise a URL the page marks noindex. The old
            // `latestMedianPrice > 0` filter excluded every suburb in QLD, WA,
            // ACT, TAS and NT, states with no ingested Valuer-General feed ,
            // regardless of how much Census and amenity content the page had.
            .filter((s) =>
              isSuburbSitemapEligible({
                salCode: s.salCode,
                salName: s.salName,
                latestMedianPrice: s.latestMedianPrice,
                population: s.population,
              }),
            )
            .map((s) => ({
              state: stateSlug(st),
              suburb: suburbSlug(s.salName, s.postcode),
              lastModified:
                s.latestPeriod && typeof s.latestPeriod.seconds === "bigint"
                  ? new Date(Number(s.latestPeriod.seconds) * 1000).toISOString()
                  : undefined,
            }));
          return [stateSlug(st), urls] as const;
        } catch (e) {
          console.error(`housing suburb urls (${st}):`, e);
          return [stateSlug(st), [] as SuburbUrl[]] as const;
        }
      }),
    );
    for (const [slug, urls] of perState) perStateEntries.set(slug, urls);
    priceDropsLastMod = await priceDropsAsOf;
  }

  // Council hub: one index per state and one page per council with a page.
  // lastmod is the newest period in any of the council's series (data, not
  // render time); the index takes its newest council.
  type CouncilUrl = { state: string; slug: string; lastModified?: string };
  const perStateCouncils = new Map<string, CouncilUrl[]>();
  if (!skipForBuild()) {
    const housingClient = createClient(HousingService, connectTransport());
    const perState = await Promise.all(
      ALL_STATES.map(async (st) => {
        try {
          const res = await housingClient.listCouncils({ stateCode: st });
          return [
            stateSlug(st),
            res.councils
              .filter((c) => c.slug && (c.kind === "council" || c.kind === "unincorporated"))
              .map((c) => ({
                state: stateSlug(st),
                slug: c.slug,
                lastModified: c.dataThrough ? `${c.dataThrough}T00:00:00.000Z` : undefined,
              })),
          ] as const;
        } catch (e) {
          console.error(`housing council urls (${st}):`, e);
          return [stateSlug(st), [] as CouncilUrl[]] as const;
        }
      }),
    );
    for (const [slug, urls] of perState) perStateCouncils.set(slug, urls);
  }

  const allSuburbUrls = [...perStateEntries.values()].flat();
  const newestHousingPeriod = newestLastMod(
    allSuburbUrls.map((suburb) => suburb.lastModified),
  );

  return [
    // The housing hub's signal is the newest price period anywhere in the country.
    {
      url: `${baseUrl}/housing`,
      lastModified: newestHousingPeriod,
    },
    // Capital price routes are registry-owned like the fixed rankings. Until
    // this sitemap has a capital-series date feed, inherit the corresponding
    // state housing signal rather than inventing a separate lastmod.
    { url: `${baseUrl}/housing/capitals`, lastModified: newestHousingPeriod },
    ...CAPITALS.map((capital) => {
      const capitalStateSlug = stateSlug(capital.stateCode);
      return {
        url: `${baseUrl}/housing/capitals/${capital.slug}`,
        lastModified: newestLastMod(
          (perStateEntries.get(capitalStateSlug) ?? []).map(
            (suburb) => suburb.lastModified,
          ),
        ),
      };
    }),
    // Fixed suburb ranking pages derive from the same state payloads. The hub
    // follows the newest national price period; each ranking follows the state
    // whose suburbs it orders, so lastmod remains a real data signal.
    { url: `${baseUrl}/housing/rankings`, lastModified: newestHousingPeriod },
    ...HOUSING_RANKING_SLUGS.map((slug) => {
      const ranking = HOUSING_RANKINGS[slug]!;
      const rankingStateSlug = stateSlug(ranking.stateCode);
      return {
        url: `${baseUrl}/housing/rankings/${slug}`,
        lastModified: newestLastMod(
          (perStateEntries.get(rankingStateSlug) ?? []).map(
            (suburb) => suburb.lastModified,
          ),
        ),
      };
    }),
    // Calculators are static tools with no data date, no fabricated lastmod.
    { url: `${baseUrl}/housing/calculators` },
    { url: `${baseUrl}/price-drops`, lastModified: priceDropsLastMod },
    // NOTE: /housing/suburbs is deliberately NOT listed, next.config.mjs 301s
    // it to /housing (the hub page was deprecated 2026-06-29); sitemapping it
    // would advertise a permanent redirect.
    ...housingStateSlugs.map((slug) => ({
      url: `${baseUrl}/housing/${slug}`,
      lastModified: newestLastMod(
        (perStateEntries.get(slug) ?? []).map((s) => s.lastModified),
      ),
    })),
    // Clean canonical URLs, the form suburbHref links everywhere: the page
    // resolves the SAL from the slug alone and ignores any query.
    ...allSuburbUrls.map((s) => ({
      url: `${baseUrl}/housing/${s.state}/${s.suburb}`,
      lastModified: s.lastModified,
    })),
    ...[...perStateCouncils].flatMap(([state, councils]) =>
      councils.length
        ? [
            {
              url: `${baseUrl}/housing/${state}/council`,
              lastModified: newestLastMod(councils.map((c) => c.lastModified)),
            },
            ...councils.map((c) => ({
              url: `${baseUrl}/housing/${c.state}/council/${c.slug}`,
              lastModified: c.lastModified,
            })),
          ]
        : [],
    ),
  ];
}

/* ----------------------------------------------------------- politicians -- */

/**
 * Registers of Members'/Senators' Interests. Profiles are filtered to those
 * with at least one matched declaration, mirroring the housing-suburb filter:
 * the sitemap must never advertise a page the route marks noindex.
 *
 * THE HUB URLS ARE GATED ON THE REGISTER ACTUALLY BEING ON (§6.3 open item 2).
 * POLITICIAN_INTERESTS_ENABLED is a takedown switch: with it off the rpcs
 * return empty by design, but the routes still render, so a sitemap that
 * advertises them unconditionally hands a crawler empty pages about named
 * individuals during exactly the period someone flipped the switch to stop
 * publishing them. The gate is the DATA, not a second copy of the env var.
 *
 * No lastmod anywhere in this section: the register RPCs expose no per-record
 * revision date, and the ASIC data date this section used to borrow was pure
 * noise. (Follow-up: surface an updated_at on ListPoliticians.)
 */
export async function buildPoliticiansSitemap(): Promise<SitemapEntry[]> {
  const politicianHubs: SitemapEntry[] = [
    { url: `${baseUrl}/politicians` },
    { url: `${baseUrl}/politicians/short-interest` },
    { url: `${baseUrl}/politicians/changes` },
    { url: `${baseUrl}/politicians/gifts` },
    { url: `${baseUrl}/politicians/compare` },
    // The AEC funding explorer. Gated with the other three on the REGISTER
    // actually being on, deliberately: a takedown of the register empties the
    // politician corpus every one of these hubs is reached through. It has its
    // own switch (AEC_DONATIONS_ENABLED) for a funding-specific dispute.
    { url: `${baseUrl}/politicians/donations` },
  ];

  if (skipForBuild()) return politicianHubs;

  try {
    const { getPoliticianSlugs } = await import("~/app/actions/getPoliticians");
    const slugs = (await getPoliticianSlugs()) ?? [];
    // Zero politicians means the feature is off (or the corpus is unloaded).
    // Either way there is nothing to index. Note this tests the FULL list, not
    // the hasInterests subset: a register that is on but has matched nothing
    // yet is still a real surface worth advertising.
    if (slugs.length === 0) return [];
    return politicianHubs.concat(
      slugs
        .filter((s) => s.hasInterests)
        .map((s) => ({ url: `${baseUrl}/politicians/${s.slug}` })),
    );
  } catch {
    // An OUTAGE IS NOT A TAKEDOWN. A failed call says nothing about whether the
    // feature is published, so the hubs stay and the sitemap does not silently
    // shrink because the API blipped.
    return politicianHubs;
  }
}

/* ------------------------------------------------------------- ownership -- */

/** A notice date ("2026-10-20") as a lastmod; anything else is no signal. */
function noticeDateLastMod(date: string | undefined): string | undefined {
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00.000Z` : undefined;
}

/** The register list is read in pages of this size, and the sitemap lists at most this many register pages. */
const REGISTER_PAGE_SIZE = 100;
const REGISTER_SITEMAP_CAP = 1000;

/**
 * The register pages: every stock with a current holder, in the register list's own
 * order (disclosed, largest first), up to the cap. The predicate is the one the
 * register page's robots tag applies (registerIsIndexable, holders at least one),
 * and the codes are the ones its route accepts. The list carries the counted
 * interests, not the holder count, and the two agree: countedHoldings keeps one
 * holding per family and per interest, so a stock with a current holder always
 * keeps a counted interest, and a stock without one has none.
 *
 * A page the list did not answer drops every register page from this build, the way
 * a failed institution read drops the institutions: a partial list would read as the
 * whole register, and an outage is not a takedown.
 */
async function registerPageEntries(): Promise<SitemapEntry[]> {
  try {
    const { loadStockRegisters } = await import("~/app/actions/ownershipExplorer");
    const offsets = Array.from(
      { length: REGISTER_SITEMAP_CAP / REGISTER_PAGE_SIZE },
      (_, i) => i * REGISTER_PAGE_SIZE,
    );
    const pages = await Promise.all(
      offsets.map((offset) => loadStockRegisters({ limit: REGISTER_PAGE_SIZE, offset })),
    );
    if (pages.some((page) => !page.ok)) {
      console.error("Failed to fetch the register list for sitemap: a page was not answered.");
      return [];
    }
    const entries = pages
      .flatMap((page) => page.rows)
      .filter(
        (row) => REGISTER_CODE_PATTERN.test(row.code) && registerIsIndexable({ holders: Number(row.interests) }),
      )
      .map((row) => ({
        url: `${baseUrl}${registerHref(row.code)}`,
        lastModified: noticeDateLastMod(row.latestNotice),
      }));
    // The ten reads are in flight together, so a universe swap between them can repeat
    // a code at a page boundary: each register is counted once, before the cap.
    return dedupeEntries(entries).slice(0, REGISTER_SITEMAP_CAP);
  } catch (error) {
    console.error("Failed to fetch register pages for sitemap:", error);
    return [];
  }
}

/**
 * The static pages of the explorer and the workspace (spec 14.3): the notice feed, the
 * register list and the six workspace pages. Listed whatever the reads do, as the hub is.
 */
const STATIC_OWNERSHIP_PAGES = [
  "/ownership/notices",
  "/ownership/stocks",
  "/ownership/map",
  "/ownership/connections",
  "/ownership/connections/explore",
  "/ownership/activity",
  "/ownership/funds",
  "/ownership/holders",
  "/ownership/changes",
];

/**
 * The fund pages: every tracked fund at its newest file (index funds and super options).
 * The fund page sets no robots key, so each is indexable, and its lastmod is the file's
 * own date. A failed list drops the fund pages from this build, as the register list
 * does: an outage is not a takedown.
 */
async function fundPageEntries(): Promise<SitemapEntry[]> {
  try {
    const { loadFunds } = await import("~/app/actions/ownershipFunds");
    const page = await loadFunds();
    if (!page.ok) {
      console.error("Failed to fetch the fund list for sitemap: the list was not answered.");
      return [];
    }
    return dedupeEntries(
      page.funds.map((fund) => ({
        url: `${baseUrl}${fundHref(fund.key)}`,
        lastModified: noticeDateLastMod(fund.asAt),
      })),
    );
  } catch (error) {
    console.error("Failed to fetch fund pages for sitemap:", error);
    return [];
  }
}

/**
 * /ownership, the explorer and workspace pages, the institution pages the page itself
 * indexes, the register pages and the fund pages.
 *
 * The SAME predicate as the page's robots tag (institutionIsIndexable),
 * applied to what ListInstitutions carries: the stake count, not the holdings
 * files, so only institutions with a current substantial holding are listed
 * and every one of them is indexable (lib/ownership/indexability.ts). The
 * list is ordered by current stakes, most first, so the 200 it returns hold
 * every institution with a stake while fewer than 200 have one (56 of 145 on
 * 2026-10-21). It is the hub's own call, so it shares the hub's cache.
 *
 * lastmod: an institution's newest notice read; the hub's is the ownership
 * data's asOf (the newest notice read anywhere), which it used to borrow from
 * the ASIC short-position date. A failed read leaves the hub and the explorer
 * pages listed and bare: an outage is not a takedown, and no date is better than
 * a borrowed one.
 */
export async function buildOwnershipSitemap(): Promise<SitemapEntry[]> {
  const hub: SitemapEntry = { url: `${baseUrl}/ownership` };
  // The explorer and workspace pages are static, so they are listed whatever the reads do.
  const explorer: SitemapEntry[] = STATIC_OWNERSHIP_PAGES.map((path) => ({ url: `${baseUrl}${path}` }));
  // The trader directory and its source-specific profiles have independent filing dates.
  const traders = [TRADERS_PATH, ...TRADERS.map(traderHref), AUSTRALIAN_INVESTORS_PATH, ...AUSTRALIAN_INVESTORS.map((p) => investorHref(p.slug))].map((path) => ({ url: `${baseUrl}${path}` }));
  if (skipForBuild()) return [hub, ...explorer, ...traders];

  try {
    const { getOwnershipOverview, listInstitutions } = await import("~/app/actions/getOwnership");
    const [overview, directory, registers, funds] = await Promise.all([
      getOwnershipOverview(),
      listInstitutions("", "", 200, 0),
      registerPageEntries(),
      fundPageEntries(),
    ]);
    const institutions: SitemapEntry[] = (directory?.institutions ?? [])
      .filter((inst) => inst.slug && institutionIsIndexable(inst))
      .map((inst) => ({
        url: `${baseUrl}/ownership/${inst.slug}`,
        lastModified: noticeDateLastMod(inst.latestNoticeDate),
      }));
    // The explorer pages are dated by the newest notice read, as the hub is.
    const asOf = noticeDateLastMod(overview?.asOf);
    return [
      { ...hub, lastModified: asOf },
      ...explorer.map((entry) => ({ ...entry, lastModified: asOf })),
      ...traders,
      ...institutions,
      ...registers,
      ...funds,
    ];
  } catch (error) {
    console.error("Failed to fetch ownership institutions for sitemap:", error);
    return [hub, ...explorer, ...traders];
  }
}
