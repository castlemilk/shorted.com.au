import Link from "next/link";
import { notFound } from "next/navigation";
import "~/styles/uplift/reading.css";
import { describeTake, loadTake } from "~/app/news/[slug]/take";
import { beatFromByline, fmtTakeDate } from "~/@/components/news/masthead/shared";
import { TakeText } from "~/@/components/news/take-text";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Article, ArticleText } from "~/@/components/uplift/reading/article";
import { Frame } from "~/@/components/uplift/reading/cards";
import { TakeEnd } from "~/@/components/uplift/reading/take-end";
import { safeExternalHref } from "~/@/lib/safe-external-href";

/** `/news/[slug]` in the uplift. The current one is app/news/[slug]/page.tsx. */
export { generateMetadata } from "~/app/news/[slug]/page";

// As app/news/[slug]/page.tsx: a failed read fails the render, so the last good page stays.
export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function TakePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const take = await loadTake(slug);
  if (!take) return notFound();
  const { url, publishedISO, description, stock, newsArticleSchema, breadcrumbItems } =
    await describeTake(take, slug);

  const minutes = take.wordCount > 0 ? Math.max(1, Math.round(take.wordCount / 220)) : 0;
  const short = stock?.percentageShorted;
  const source = take.sourceUrl ? safeExternalHref(take.sourceUrl) : undefined;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <LLMMeta
        title={take.headline}
        description={description}
        url={url}
        lastUpdated={publishedISO}
        dataSource="ASIC short-position data + verified Australian news publishers"
      />
      <BreadcrumbStructuredData items={breadcrumbItems} />
      <JsonLd data={newsArticleSchema} />

      <Article
        head={
          <>
            <PageHead
              crumbs={breadcrumbItems.slice(0, -1)}
              kicker={beatFromByline(take.byline) ?? "Newsroom"}
              title={take.headline}
              lead={
                take.standfirst && <span className="article-summary">{take.standfirst}</span>
              }
            />
            <ul className="sh-rd-meta" aria-label="About this story">
              <li>
                <b>{take.byline ? take.byline : "Shorted Editorial"}</b>
              </li>
              {publishedISO && (
                <li>
                  <time dateTime={publishedISO}>{fmtTakeDate(take.publishedAt)}</time>
                </li>
              )}
              {minutes > 0 && <li>{minutes} min read</li>}
              {take.stockCode && (
                <li>
                  <Link href={`/shorts/${take.stockCode}`} prefetch={false} className="sh-ticker">
                    <span className="sh-ticker-code">{take.stockCode}</span>
                    <span className="sh-ticker-name">
                      {typeof short === "number" && Number.isFinite(short)
                        ? `${short.toFixed(2)}% shorted`
                        : "ASIC position"}
                    </span>
                  </Link>
                </li>
              )}
            </ul>
            {take.heroImageUrl && (
              <figure className="sh-rd-cover">
                <Frame
                  src={take.heroImageUrl}
                  alt={take.heroCaption ? take.heroCaption : take.headline}
                  priority
                  sizes="(max-width: 900px) 100vw, 900px"
                />
                {(take.heroCaption ?? take.heroCredit) && (
                  <figcaption className="sh-rd-credit">
                    <span>{take.heroCaption}</span>
                    <span>{take.heroCredit}</span>
                  </figcaption>
                )}
              </figure>
            )}
          </>
        }
      >
        <ArticleText>
          <TakeText take={take} />
        </ArticleText>
        <div>
          {take.sourceUrl && (
            <p className="sh-rd-note">
              Originally reported by{" "}
              {source ? (
                <a href={source} target="_blank" rel="noopener noreferrer">
                  {take.sourceName || take.sourceUrl}
                </a>
              ) : (
                take.sourceName || take.sourceUrl
              )}
              . This Shorted Take is editorial commentary, not the original article.
            </p>
          )}
          <p className="sh-rd-note">
            Not financial advice. Sourced from official ASIC short-position data and public news
            reports.
          </p>
        </div>
        {take.stockCode && <TakeEnd stockCode={take.stockCode} excludeSlug={slug} />}
      </Article>
    </main>
  );
}
