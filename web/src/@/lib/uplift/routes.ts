/**
 * The pages that have an uplift (redesigned) version.
 *
 * Each entry is a public path that also exists under `app/uplift/<path>`. When the
 * `web-ui-uplift` flag is on for a visitor, the middleware rewrites the request there, so
 * each look keeps its own ISR page and neither can be cached as the other. A path that is
 * not listed here is served exactly as before, whatever the flag says.
 *
 * To add a page: create it under `app/uplift/`, add its pattern here AND its matcher to
 * `config.matcher` in `middleware.ts` (Next reads that list at build time, so it cannot be
 * derived). `routes.test.ts` fails when any of the three is missing.
 *
 * Kept free of imports: the middleware bundles this file for the Edge runtime.
 */
export interface UpliftRoute {
  /** The route as `app/` spells it, for example `/shorts/[stockCode]`. */
  route: string;
  /** Matches the public pathname. */
  pattern: RegExp;
  /** The `config.matcher` entry in middleware.ts that covers it. */
  matcher: string;
}

/** The segment under `app/` that holds the uplift pages. Never linked, never public. */
export const UPLIFT_SEGMENT = "uplift";
export const UPLIFT_PREFIX = `/${UPLIFT_SEGMENT}`;

/**
 * One part of an address in place of `[param]`. Never the share picture beside the page, nor
 * `/housing/drops`, whose own page sends it on to `/price-drops`.
 */
const PARAM = "(?!opengraph-image|twitter-image|drops$)[^/.]+";

/** A page whose addresses are its route with every `[param]` filled in. */
const page = (route: string): UpliftRoute => ({
  route,
  pattern: new RegExp(
    `^${route.replace(/\/\[\[\.\.\.\w+\]\]/, `(?:/${PARAM})*`).replace(/\[\w+\]/g, PARAM)}$`,
  ),
  matcher: route.replace(/\[\[\.\.\.(\w+)\]\]/, ":$1*").replace(/\[(\w+)\]/g, ":$1"),
});

/** The current pages in the uplift's look: `app/uplift/(kept)`. */
const KEPT_ROUTES = [
  "/alerts",
  "/battlegrounds",
  "/calculators",
  "/calculators/dislocation-matrix",
  "/calculators/portfolio-stress-test",
  "/calculators/reverse-dcf",
  "/calculators/short-squeeze",
  "/compare",
  "/compare/[pair]",
  "/dashboards",
  "/industry",
  "/industry-intelligence",
  "/industry/[slug]",
  "/market",
  "/market-moves",
  "/market/[date]",
  "/portfolio",
  "/pulse",
  "/pulse/digest",
  "/pulse/divergence",
  "/scans",
  "/scans/[slug]",
  "/screener",
  "/seasonality",
  "/shorts",
  "/statistics",
  "/stocks",
  "/strategies",
  "/strategies/[strategy]",
  "/strategies/[strategy]/backtest",
  "/strategies/[strategy]/rules",
  "/strategies/[strategy]/signals",
  "/strategies/[strategy]/trades",
  "/strategies/changelog",
  "/strategies/compare",
  "/strategies/my",
  "/strategies/short-backtest",
  "/templates",
  "/themes",
  "/themes/[slug]",
  "/top",
];

/** The rest of the current site in the uplift's look. */
const REST_ROUTES = [
  "/about",
  "/alerts/unsubscribe",
  "/authors",
  "/authors/[slug]",
  "/blog",
  "/blog/[slug]",
  "/blog/category/[category]",
  "/capital-raisings",
  "/cash-runway",
  "/chart/[code]",
  "/chat",
  "/contact",
  "/data",
  "/developer",
  "/directory",
  "/directory/[letter]",
  "/disclaimer",
  "/discord/settings",
  "/docs/api",
  "/docs/api/[endpoint]",
  "/docs/api/clients/[language]",
  "/docs/data-licence",
  "/docs/discord",
  "/docs/embeds",
  "/docs/llm-context",
  "/docs/mcp",
  "/economy",
  "/economy/[state]",
  "/economy/[state]/[topic]",
  "/faq",
  "/features",
  "/features/the-widow-maker",
  "/glossary",
  "/glossary/[term]",
  "/housing",
  "/housing/[state]",
  "/housing/[state]/[suburb]",
  "/housing/[state]/council",
  "/housing/[state]/council/[slug]",
  "/housing/calculators",
  "/housing/capitals",
  "/housing/capitals/[slug]",
  "/housing/property/[addressKey]",
  "/housing/rankings",
  "/housing/rankings/[slug]",
  "/insider-trading",
  "/insider-trading/[stockCode]",
  "/learn",
  "/learn/[slug]",
  "/methodology",
  "/metrics",
  "/news",
  "/news/[slug]",
  "/oauth/authorize",
  "/ownership",
  "/ownership/[slug]",
  "/ownership/activity",
  "/ownership/changes",
  "/ownership/connections",
  "/ownership/connections/explore/[[...node]]",
  "/ownership/funds",
  "/ownership/funds/[fund]",
  "/ownership/holders",
  "/ownership/map",
  "/ownership/notices",
  "/ownership/stocks",
  "/ownership/stocks/[code]",
  "/ownership/traders",
  "/ownership/traders/[slug]",
  "/ownership/traders/asx/[code]",
  "/ownership/traders/asx/[code]/holders",
  "/ownership/traders/australia",
  "/ownership/traders/australia/[slug]",
  "/politicians",
  "/politicians/[slug]",
  "/politicians/changes",
  "/politicians/compare",
  "/politicians/donations",
  "/politicians/gifts",
  "/politicians/short-interest",
  "/press",
  "/price-drops",
  "/pricing",
  "/privacy",
  "/reports",
  "/reports/monthly/[slug]",
  "/reports/weekly",
  "/reports/weekly/[slug]",
  "/reports/yearly/[slug]",
  "/roadmap",
  "/search",
  "/short-flow",
  "/signin",
  "/signup",
  "/squeeze-radar",
  "/subscribe/success",
  "/technology",
  "/terms",
  "/unsubscribe",
  "/welcome",
];

export const UPLIFT_ROUTES: readonly UpliftRoute[] = [
  { route: "/", pattern: /^\/$/, matcher: "/" },
  { route: "/shorts/[stockCode]", pattern: /^\/shorts\/[A-Za-z0-9]{1,4}$/, matcher: "/shorts/:code" },
  // Each tab by name, so an address that is no tab keeps the 404 it has today.
  ...["short-interest", "strategy", "financials", "company", "news", "community"].map((tab) => ({
    route: `/shorts/[stockCode]/${tab}`,
    pattern: new RegExp(`^/shorts/[^/]+/${tab}$`),
    matcher: "/shorts/:code/:tab",
  })),
  {
    route: "/shorts/[stockCode]/community/[threadId]",
    pattern: /^\/shorts\/[^/]+\/community\/[^/]+$/,
    matcher: "/shorts/:code/community/:thread",
  },
  ...KEPT_ROUTES.map(page),
  ...REST_ROUTES.map(page),
];

export function hasUpliftPage(pathname: string): boolean {
  return UPLIFT_ROUTES.some(({ pattern }) => pattern.test(pathname));
}

/**
 * Pages only the uplift has. With the flag off their addresses are not found, as they are today,
 * so nothing outside the uplift may link to them.
 */
export const NEW_PAGES: readonly string[] = ["/contact", "/docs/embeds", "/docs/mcp"];

/** The internal path that serves the uplift version of a public path. */
export function upliftPathFor(pathname: string): string {
  return pathname === "/" ? UPLIFT_PREFIX : `${UPLIFT_PREFIX}${pathname}`;
}

/** True for a request that names the internal tree directly. */
export function isUpliftPath(pathname: string): boolean {
  return pathname === UPLIFT_PREFIX || pathname.startsWith(`${UPLIFT_PREFIX}/`);
}
