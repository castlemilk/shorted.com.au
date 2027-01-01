/**
 * The crawler lists robots.txt, the data-licence page and the Cloudflare
 * redirect share. They live here, not in app/robots.txt/route.ts, because a
 * Next.js route file may export only its handlers and route config: `next
 * build` rejects any other export ("does not match the required types of a
 * Next.js Route"), which Jest and tsc do not check.
 */

/**
 * Crawlers that get nothing here but the data-licence page. Each is either of
 * no use to an Australian finance audience, or was measured misbehaving
 * (Cloudflare zone analytics, 7 days to 2026-11-07):
 *   - Baiduspider: 109k requests, most of them a JS-rendering bot pulling
 *     suburb topojson and script chunks.
 *   - Reflectionbot: 59k, half of them redirect pairs; it fetched each housing
 *     state page about 1,100 times a day.
 *   - ShapBot: 40k, 2k of them on /signin and the session endpoint.
 *   - Bytespider, PetalBot, MJ12bot, SemrushBot, AhrefsBot, DotBot,
 *     DataForSeoBot: training or SEO scrapers that send no readers.
 *   - RiverBot (River AI), Epochal-Search (Epochal): background crawlers that
 *     build an index for another company's AI product. Neither is a search
 *     engine readers use to reach this site.
 *   - meta-webindexer: fills the index behind Meta AI's answers. Steering it
 *     means Meta AI stops citing these pages. It is not the link-preview
 *     fetcher: facebookexternalhit stays off this list so that shared links
 *     keep their cards, as do meta-externalfetcher and Epochal-User, which
 *     fetch a page because a person asked for it.
 *
 * Write each name exactly as the crawler sends it: Cloudflare's `contains` is
 * case-sensitive, so a different capital letter never matches.
 * The Cloudflare redirect rule (`crawler_redirect_user_agents`) carries the
 * same list and steers them to /docs/data-licence at the edge, so one that
 * ignores robots.txt still never reaches the origin. A Terraform test holds
 * the two lists equal.
 */
export const STEERED_CRAWLERS = [
  "Baiduspider",
  "Bytespider",
  "PetalBot",
  "MJ12bot",
  "SemrushBot",
  "AhrefsBot",
  "DotBot",
  "DataForSeoBot",
  "Reflectionbot",
  "ShapBot",
  "SERankingBacklinksBot",
  "KeenableBot",
  "ExaSearchBot",
  "BLEXBot",
  "Amazonbot",
  "Meta-ExternalAgent",
  "RiverBot",
  "meta-webindexer",
  "Epochal-Search",
];

/** Where a steered crawler is sent, and the one page it may read. */
export const DATA_LICENCE_PATH = "/docs/data-licence";

/** Route roots reserved for private or non-content product surfaces. */
export const PRIVATE_CRAWL_ROOTS = [
  "/admin",
  "/alerts",
  "/billing",
  "/chat",
  "/dashboards",
  "/developer",
  "/portfolio",
] as const;
