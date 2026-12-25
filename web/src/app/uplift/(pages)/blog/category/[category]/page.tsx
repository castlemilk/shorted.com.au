import { notFound } from "next/navigation";
import "~/styles/uplift/reading.css";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { TextLink } from "~/@/components/uplift/primitives";
import { BlogCategories } from "~/@/components/uplift/reading/blog-categories";
import { PostCards } from "~/@/components/uplift/reading/cards";
import { siteConfig } from "~/@/config/site";
import { getAllPosts } from "~/@/lib/api";
import { countByCategory, toBlogCard } from "~/@/lib/blog/cards";
import { BLOG_CATEGORY_SLUGS, blogCategoryPath, getBlogCategory } from "~/@/lib/blog/categories";
import { blogItemListEntry } from "~/@/lib/blog/structured-data";

/** `/blog/category/[category]` in the uplift. The current one is app/blog/category/[category]/page.tsx. */
export { generateMetadata } from "~/app/blog/category/[category]/page";

// As app/blog/category/[category]/page.tsx.
export const revalidate = 86400;
export const dynamicParams = false;
/** All of them: with no other params allowed, an empty list would make every category a 404. */
export function generateStaticParams(): Array<{ category: string }> {
  return BLOG_CATEGORY_SLUGS.map((category) => ({ category }));
}

export default async function BlogCategoryPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const category = getBlogCategory((await params).category);
  if (!category) notFound();

  const all = getAllPosts().map(toBlogCard);
  const posts = all.filter((post) => post.category.slug === category.slug);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Blog", url: `${siteConfig.url}/blog` },
          { name: category.label, url: `${siteConfig.url}${blogCategoryPath(category.slug)}` },
        ]}
      />
      <ItemListStructuredData
        name={`${category.title}: Shorted Blog`}
        description={category.description}
        itemType="BlogPosting"
        items={posts.map(blogItemListEntry)}
      />

      <PageHead
        crumbs={[{ label: "Blog", href: "/blog" }, { label: category.label }]}
        kicker={`${posts.length} ${posts.length === 1 ? "article" : "articles"}`}
        title={category.title}
        lead={category.description}
      />
      <BlogCategories active={category.slug} counts={countByCategory(all)} />

      {posts.length > 0 ? (
        <section aria-label={`${category.label} articles`}>
          <PostCards posts={posts} level="h2" first={1} />
        </section>
      ) : (
        <p>
          Nothing filed under {category.label} yet.{" "}
          <TextLink href="/blog">Browse every article</TextLink>.
        </p>
      )}

      <p className="sh-rd-note">
        <TextLink href="/blog">All articles</TextLink>. Short positions come from ASIC’s daily reports
        with a T+4 trading-day delay, and nothing here is financial advice.
      </p>
    </main>
  );
}
