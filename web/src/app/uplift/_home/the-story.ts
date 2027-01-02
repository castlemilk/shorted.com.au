import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FEATURED } from "~/@/components/news/masthead/featured";
import { getAllPosts } from "~/@/lib/api";
import { blogPostPath, toBlogCard } from "~/@/lib/blog/cards";
import type { BlogCategorySlug } from "~/@/lib/blog/categories";
import { pickStory, type Story } from "~/@/lib/uplift/home-story";

const KINDS: Record<BlogCategorySlug, string> = {
  guides: "Guide",
  analysis: "Analysis",
  housing: "Housing",
  product: "What’s new",
};

/** Every article and feature that could lead the page. */
function stories(): Story[] {
  const articles = getAllPosts()
    .map(toBlogCard)
    .map(({ slug, title, date, category, standfirst, excerpt, coverImage }) => ({
      title,
      href: blogPostPath(slug),
      date,
      kind: KINDS[category.slug],
      guide: category.slug === "guides",
      standfirst: standfirst ?? excerpt,
      ...(coverImage && { cover: { src: coverImage } }),
    }));
  const features = FEATURED.map(({ href, headline, standfirst, image, date }) => ({
    title: headline,
    href,
    date,
    kind: "Investigation",
    standfirst,
    ...(image && { cover: { src: image } }),
  }));
  return [...articles, ...features];
}

/** The newest story, with the size of its cover where the file can be read. */
export function theStory(now = new Date()): Story | null {
  const story = pickStory(stories(), now);
  return story?.cover ? { ...story, cover: { ...story.cover, ...sizeOf(story.cover.src) } } : story;
}

/** The width and height that a WebP file says it has. Every cover here is one. */
function sizeOf(src: string): { width: number; height: number } | undefined {
  try {
    const file = readFileSync(join(process.cwd(), "public", src));
    const kind = file.toString("latin1", 12, 16);
    if (kind === "VP8 ") return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8X") return { width: file.readUIntLE(24, 3) + 1, height: file.readUIntLE(27, 3) + 1 };
    if (kind === "VP8L") {
      const bits = file.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  } catch {
    // Not in this build, or on another site.
  }
  return undefined;
}
