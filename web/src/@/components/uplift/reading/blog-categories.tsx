import Link from "next/link";
import type { BlogCategoryCounts } from "~/@/lib/blog/cards";
import {
  BLOG_CATEGORIES,
  blogCategoryPath,
  type BlogCategorySlug,
} from "~/@/lib/blog/categories";

/** The blog's shelves, each its own page. An empty one is not offered. */
export function BlogCategories({
  active,
  counts,
}: {
  active: "all" | BlogCategorySlug;
  counts: BlogCategoryCounts;
}) {
  const shelves = [
    { slug: "all", label: "All", href: "/blog" },
    ...BLOG_CATEGORIES.filter(({ slug }) => counts[slug] > 0).map(({ slug, label }) => ({
      slug,
      label,
      href: blogCategoryPath(slug),
    })),
  ] as const;
  return (
    <nav aria-label="Blog categories">
      <ul className="sh-rd-pills">
        {shelves.map(({ slug, label, href }) => {
          const count = counts[slug as keyof BlogCategoryCounts];
          return (
            <li key={slug}>
              <Link
                href={href}
                prefetch={false}
                className="sh-rd-pill"
                aria-current={slug === active ? "page" : undefined}
                aria-label={`${label}, ${count} ${count === 1 ? "article" : "articles"}`}
              >
                {label}
                <span className="sh-num" aria-hidden>
                  {count}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
