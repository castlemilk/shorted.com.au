import { notFound } from "next/navigation";
import "~/styles/uplift/reading.css";
import { articlesData } from "~/app/learn/[slug]/articles-data";
import { generateMetadata as current } from "~/app/learn/[slug]/page";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { ArticleSchema } from "~/@/components/seo/article-schema";
import {
  BreadcrumbListSchema,
  FAQStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, RowList, Section } from "~/@/components/uplift/primitives";
import { Article, ArticleText, Questions } from "~/@/components/uplift/reading/article";
import { withContents } from "~/@/components/uplift/reading/headings";
import { siteConfig } from "~/@/config/site";
import { formatBlogDateLong } from "~/@/lib/blog/cards";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/learn/[slug]` in the uplift. The current one is app/learn/[slug]/page.tsx. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), {
    alt: "Short selling on the ASX, explained — Shorted.com.au",
  });
}

/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function LessonPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = articlesData[slug];
  if (!article) notFound();

  const url = `${siteConfig.url}/learn/${slug}`;
  const { body, contents } = withContents(article.content);
  const related = article.relatedArticles.flatMap((key) => {
    const other = articlesData[key];
    return other ? [{ key, title: other.title, description: other.description }] : [];
  });

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Learn", url: `${siteConfig.url}/learn` },
          { name: article.title, url },
        ]}
      />
      <ArticleSchema
        title={article.title}
        description={article.description}
        datePublished={article.datePublished}
        dateModified={article.dateModified}
        url={url}
        authorName={siteConfig.author}
        image={`${url}/opengraph-image`}
        keywords={[...article.topics, "short selling guide", "ASX education"]}
      />
      {article.faqs.length > 0 && <FAQStructuredData faqs={article.faqs} />}

      <Article
        contents={contents}
        head={
          <>
            <PageHead
              crumbs={[{ label: "Learn", href: "/learn" }, { label: article.title }]}
              kicker={`${article.level} · ${article.readTime}`}
              title={article.title}
              lead={<span className="article-summary">{article.description}</span>}
            />
            <ul className="sh-rd-meta" aria-label="About this guide">
              <li>
                Updated{" "}
                <time dateTime={article.dateModified}>{formatBlogDateLong(article.dateModified)}</time>
              </li>
              {article.topics.map((topic) => (
                <li key={topic} className="sh-badge sh-badge--neutral">
                  {topic}
                </li>
              ))}
            </ul>
          </>
        }
      >
        <ArticleText>{body}</ArticleText>

        {article.faqs.length > 0 && (
          <Section id="questions" title="Common questions">
            <Questions items={article.faqs} />
          </Section>
        )}

        <Section
          id="apply"
          title="Apply this on live ASIC data"
          sub="Run interactive ASX short-interest models and compare peers using daily ASIC T+4 filings."
        >
          <div className="sh-actions">
            <ButtonLink href="/calculators">Short squeeze and reverse DCF calculators</ButtonLink>
            <ButtonLink href="/strategies/short-backtest">Short interest backtester</ButtonLink>
            <ButtonLink href="/pulse/divergence">Divergence signals</ButtonLink>
            <ButtonLink href="/compare">Compare ASX peers</ButtonLink>
            <ButtonLink href="/themes">Thematic short baskets</ButtonLink>
          </div>
        </Section>

        <div className="sh-kept">
          <DigestSubscribeStrip context="learn" />
        </div>

        {related.length > 0 && (
          <Section id="continue" title="Continue learning">
            <RowList
              label="Related guides"
              rows={related.map(({ key, title, description }) => ({
                key,
                href: `/learn/${key}`,
                title,
                meta: description,
              }))}
            />
          </Section>
        )}

        <div className="sh-actions">
          <ButtonLink href="/learn" icon="arrow-left">
            All guides
          </ButtonLink>
          <ButtonLink href="/top" variant="primary" iconRight="arrow-right">
            View top shorts
          </ButtonLink>
        </div>
      </Article>
    </main>
  );
}
