/**
 * The home page's blog rows. Pure.
 */
import { HOME_BLOG_SIZE, type HomeBlogPost } from "./model";
import { isIsoDay, sydneyDayOfMs } from "./series";

/** The post fields the rows read. */
export interface BlogPostInput {
  slug?: string | null;
  title?: string | null;
  date?: string | null;
}

/** A frontmatter date as an ISO day: a calendar day as written, a timestamp in Sydney time. */
function postDay(date: string | null | undefined): string | null {
  const value = date?.trim() ?? "";
  if (isIsoDay(value)) return value;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? sydneyDayOfMs(ms) : null;
}

/**
 * The newest `limit` posts with a slug, a title and a readable date, in the
 * order given (getAllPosts sorts newest first).
 */
export function toHomeBlog(
  posts: readonly BlogPostInput[],
  limit = HOME_BLOG_SIZE,
): HomeBlogPost[] {
  const rows: HomeBlogPost[] = [];
  for (const post of posts) {
    const slug = post.slug?.trim();
    const title = post.title?.trim();
    const date = postDay(post.date);
    if (!slug || !title || !date) continue;
    rows.push({ title, href: `/blog/${slug}`, date });
    if (rows.length >= limit) break;
  }
  return rows;
}
