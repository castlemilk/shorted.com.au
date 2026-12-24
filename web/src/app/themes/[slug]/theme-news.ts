import { getStockHeadlines, type StockHeadline } from "~/app/actions/getStockNews";

// How many members contribute headlines to the news strip. Each is an
// unstable_cache'd read shared with that stock's own page, so the marginal
// cost of a warm cache is nil; the cap bounds the COLD case.
const NEWS_MEMBERS = 6;
const NEWS_ITEMS = 8;

/**
 * Latest headlines across the theme's most-shorted members, newest first.
 *
 * Bounded fan-out (NEWS_MEMBERS), and every member is independently
 * failure-tolerant: getStockHeadlines already swallows its own errors, and the
 * per-member catch here means that even if it ever stops doing so, one sick
 * constituent drops out of the strip instead of 500ing the whole theme page.
 * A bare Promise.all would turn one bad read into a dead route.
 */
export async function fetchThemeNews(codes: string[]): Promise<
  (StockHeadline & { code: string })[]
> {
  const perStock = await Promise.all(
    codes.slice(0, NEWS_MEMBERS).map(async (code) => {
      try {
        const headlines = await getStockHeadlines(code, 3);
        return headlines.map((headline) => ({ ...headline, code }));
      } catch (err) {
        console.warn(`[ThemePage] headlines failed for ${code}:`, err);
        return [];
      }
    }),
  );
  return perStock
    .flat()
    .filter((item) => item.headline && item.url)
    .sort((a, b) => (b.publishedAtIso ?? "").localeCompare(a.publishedAtIso ?? ""))
    .slice(0, NEWS_ITEMS);
}
