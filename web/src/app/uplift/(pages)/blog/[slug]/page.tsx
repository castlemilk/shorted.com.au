import type { HTMLAttributes } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MDXRemote } from "next-mdx-remote/rsc";
import remarkGfm from "remark-gfm";
// Prism theme for fenced code blocks, as the current page.
import "prismjs/themes/prism-tomorrow.css";
import "~/styles/uplift/reading.css";
import { blogMdxComponents } from "~/@/components/blog/mdx-components";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { ArticleSchema } from "~/@/components/seo/article-schema";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { SocialShare } from "~/@/components/seo/social-share";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Section } from "~/@/components/uplift/primitives";
import { Article, ArticleText } from "~/@/components/uplift/reading/article";
import { Frame, PostCards } from "~/@/components/uplift/reading/cards";
import { headingId, markdownContents, plainText } from "~/@/components/uplift/reading/headings";
import { siteConfig } from "~/@/config/site";
import { AUTHORS } from "~/@/data/authors";
import { getAllPosts, getPostBySlug } from "~/@/lib/api";
import { stripLeadingHeading } from "~/@/lib/blog/body";
import {
  blogPostPath,
  formatBlogDateLong,
  formatReadingMinutes,
  pickRelated,
  toBlogCard,
} from "~/@/lib/blog/cards";
import { blogCategoryPath } from "~/@/lib/blog/categories";

/** `/blog/[slug]` in the uplift. The current one is app/blog/[slug]/page.tsx. */
export { generateMetadata } from "~/app/blog/[slug]/page";

// As app/blog/[slug]/page.tsx.
export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

const Heading = blogMdxComponents.h2;
/** The post's own headings, each with the address its contents list links to. */
const Addressed = ({ children, ...props }: HTMLAttributes<HTMLHeadingElement>) => (
  <Heading {...props} id={headingId(plainText(children))}>
    {children}
  </Heading>
);
const components = { ...blogMdxComponents, h1: Addressed, h2: Addressed };

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) return notFound();

  const card = toBlogCard(post);
  const url = `${siteConfig.url}${blogPostPath(slug)}`;
  const description =
    post.excerpt ||
    `Read ${post.title} on Shorted - insights into ASX short positions and market analysis.`;
  const authorName = post.author?.name || siteConfig.author;
  const authorSlug = AUTHORS.find(({ name }) => name === post.author?.name)?.slug;
  const keywords = [
    ...(post.tags ?? []),
    card.category.label,
    "ASX short selling",
    "market analysis",
  ];
  const summary = card.standfirst?.trim() ? card.standfirst : card.excerpt;
  // The heading above says the title; the body opens with it again.
  const source = stripLeadingHeading(post.content);
  const related = pickRelated(getAllPosts().map(toBlogCard), slug);
  const author = (
    <>
      {card.author.picture && <Image src={card.author.picture} alt="" width={28} height={28} />}
      <b>{card.author.name}</b>
    </>
  );

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData
        items={[
          { label: "Blog", href: "/blog" },
          { label: card.category.label, href: blogCategoryPath(card.category.slug) },
          { label: post.title, href: blogPostPath(slug) },
        ]}
      />
      <ArticleSchema
        type="BlogPosting"
        title={post.title}
        description={description}
        datePublished={post.date}
        dateModified={post.updated}
        authorName={authorName}
        authorSlug={authorSlug}
        authorImage={post.author?.picture}
        image={post.ogImage?.url || siteConfig.ogImage}
        url={url}
        articleSection={card.category.label}
        keywords={keywords}
      />
      <LLMMeta
        title={post.title}
        description={description}
        keywords={keywords}
        dataSource="Shorted Blog"
        dataFrequency="irregular"
        datePublished={post.date}
        lastUpdated={post.updated ?? post.date}
      />

      <Article
        contents={markdownContents(source)}
        head={
          <>
            <PageHead
              crumbs={[
                { label: "Blog", href: "/blog" },
                { label: card.category.label, href: blogCategoryPath(card.category.slug) },
              ]}
              kicker={card.category.label}
              title={card.title}
              lead={summary && <span className="article-summary">{summary}</span>}
            />
            <ul className="sh-rd-meta" aria-label="About this article">
              <li>
                {authorSlug ? (
                  <Link
                    href={`/authors/${authorSlug}`}
                    rel="author"
                    prefetch={false}
                    className="sh-rd-author"
                  >
                    {author}
                  </Link>
                ) : (
                  <span className="sh-rd-author">{author}</span>
                )}
              </li>
              <li>
                <time dateTime={card.date}>{formatBlogDateLong(card.date)}</time>
              </li>
              <li>{formatReadingMinutes(card.readingMinutes)}</li>
              {post.updated && (
                <li>
                  Updated <time dateTime={post.updated}>{formatBlogDateLong(post.updated)}</time>
                </li>
              )}
            </ul>
            {card.coverImage && (
              <figure className="sh-rd-cover">
                <Frame
                  src={card.coverImage}
                  alt={
                    card.coverAlt?.trim() ? card.coverAlt : `Cover illustration for ${card.title}`
                  }
                  priority
                  sizes="(max-width: 900px) 100vw, 900px"
                />
              </figure>
            )}
          </>
        }
      >
        <ArticleText>
          <div className="article-prose custom-mdx-content">
            <MDXRemote
              source={source}
              components={components}
              options={{
                parseFrontmatter: false,
                mdxOptions: { remarkPlugins: [remarkGfm], rehypePlugins: [] },
              }}
            />
          </div>
        </ArticleText>
        <div className="sh-kept">
          <SocialShare url={url} title={post.title} description={post.excerpt || ""} />
        </div>
        <div className="sh-kept">
          <DigestSubscribeStrip context="blog" />
        </div>
      </Article>

      {related.length > 0 && (
        <Section id="related" title="Keep reading" action={{ href: "/blog", label: "All articles" }}>
          <PostCards posts={related} label="Related articles" />
        </Section>
      )}
    </main>
  );
}
