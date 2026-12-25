import "~/styles/uplift/reading.css";
import { metadata as current } from "~/app/blog/page";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { BlogCategories } from "~/@/components/uplift/reading/blog-categories";
import { LeadCard, PostCards } from "~/@/components/uplift/reading/cards";
import { siteConfig } from "~/@/config/site";
import { getAllPosts } from "~/@/lib/api";
import {
  blogPostPath,
  countByCategory,
  formatBlogDate,
  formatReadingMinutes,
  toBlogCard,
} from "~/@/lib/blog/cards";
import { blogItemListEntry } from "~/@/lib/blog/structured-data";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/blog` in the uplift. The current one is app/blog/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "The Shorted Blog — ASX short selling analysis",
});

// As app/blog/page.tsx.
export const revalidate = 21600;

const TITLE = "ASX Short Selling Blog: Guides, Data and Analysis";

export default function BlogPage() {
  // Newest first, so the first is the one that leads.
  const posts = getAllPosts().map(toBlogCard);
  const [lead, ...rest] = posts;
  const description = current.description ?? "";

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Blog", url: `${siteConfig.url}/blog` },
        ]}
      />
      <ItemListStructuredData
        name="Shorted Blog"
        description={description}
        itemType="BlogPosting"
        items={posts.map(blogItemListEntry)}
      />
      <LLMMeta
        title={TITLE}
        description={description}
        keywords={[
          "ASX short selling",
          "short interest guides",
          "market analysis",
          "Australian housing data",
        ]}
        dataSource="Shorted Blog"
        dataFrequency="irregular"
        lastUpdated={lead?.date}
      />

      <PageHead
        kicker="Blog"
        title="Notes on shorting the ASX"
        lead="Guides to reading ASIC’s short-position data, data stories on crowded trades and sector rotations, and the occasional detour into Australian house prices and what we are building."
        actions={
          <ButtonLink href="/feed.xml" icon="rss">
            RSS
          </ButtonLink>
        }
      />
      <BlogCategories active="all" counts={countByCategory(posts)} />

      {lead && (
        <LeadCard
          id="lead-post"
          href={blogPostPath(lead.slug)}
          kicker={`Latest · ${lead.category.label}`}
          title={lead.title}
          text={lead.excerpt}
          cover={lead.coverImage}
          foot={
            <>
              <span>{lead.author.name}</span>
              <time dateTime={lead.date}>{formatBlogDate(lead.date)}</time>
              <span>{formatReadingMinutes(lead.readingMinutes)}</span>
            </>
          }
        />
      )}

      {rest.length > 0 && (
        <Section id="more-posts" title="More articles" sub={`${posts.length} articles, newest first.`}>
          <PostCards posts={rest} label="More articles" />
        </Section>
      )}

      <p className="sh-rd-note">
        Short positions come from ASIC’s daily reports with a T+4 trading-day delay, and nothing here
        is financial advice. See also: <TextLink href="/top">most shorted ASX stocks</TextLink>,{" "}
        <TextLink href="/reports">weekly reports</TextLink>, <TextLink href="/news">newsroom</TextLink>
        .
      </p>
    </main>
  );
}
