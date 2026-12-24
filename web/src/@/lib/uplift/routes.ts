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
];

export function hasUpliftPage(pathname: string): boolean {
  return UPLIFT_ROUTES.some(({ pattern }) => pattern.test(pathname));
}

/** The internal path that serves the uplift version of a public path. */
export function upliftPathFor(pathname: string): string {
  return pathname === "/" ? UPLIFT_PREFIX : `${UPLIFT_PREFIX}${pathname}`;
}

/** True for a request that names the internal tree directly. */
export function isUpliftPath(pathname: string): boolean {
  return pathname === UPLIFT_PREFIX || pathname.startsWith(`${UPLIFT_PREFIX}/`);
}
