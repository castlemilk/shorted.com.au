import { type Metadata } from "next";
import { notFound } from "next/navigation";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { ArticleHeader } from "~/@/components/news/article-header";
import { TakeRelated } from "~/@/components/news/take-related";
import { TakeText } from "~/@/components/news/take-text";
import { formatCompanyName } from "~/@/lib/company-name";
import { JsonLd } from "~/@/components/seo/json-ld";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { buildDescription, describeTake, loadTake } from "./take";

// On-demand ISR: nothing renders at build, and each take generates on its
// first request and is cached for 600 s. Without generateStaticParams the
// revalidate was inert and every take rendered per request
// (app/__tests__/isr-static-params.test.ts). Safe because loadTake fails the
// render on a failed read (app/__tests__/isr-degraded-render.test.ts).
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

interface Params {
  params: Promise<{ slug: string }>;
}

/**
 * Past this a headline is cut to its first clause, when that clause reads
 * alone. "<headline> — Shorted Take | Shorted" ran 96-115 characters
 * (2026-10-21) against the ~60 Google shows.
 */
const TAKE_TITLE_MAX = 80;

/**
 * The take's <title>: the headline, or for a long one its first clause ("EOS
 * short position more than doubled to 10.15% in a quarter; the price rose 25%
 * in a month" keeps the 59 characters before the semicolon). A long headline
 * with no clause break stays whole: cutting it mid-phrase would show no more
 * than Google's own truncation does, and would drop words from the title.
 */
function takeTitle(headline: string): string {
  if (headline.length <= TAKE_TITLE_MAX) return headline;
  const clause = headline.split(/;\s+|\s+[—–]\s+/)[0]?.trim() ?? "";
  return clause.length >= 30 && clause.length <= 70 ? clause : headline;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const take = await loadTake(slug);
  if (!take) {
    // A slug the API does not know: loadTake throws on a failed read, so this
    // is never a transient miss. Root layout template handles the "| Shorted"
    // suffix. The page body notFound()s, but the 404 status can be pre-empted
    // once the response has streamed — noindex it so a soft-200 never enters
    // the index.
    return {
      title: "Take not found",
      robots: { index: false, follow: false },
    };
  }
  const url = `${siteConfig.url}/news/${slug}`;
  const description = buildDescription(take.bodyMd);

  // Use the auto-generated /news/[slug]/opengraph-image route as the
  // social card — it composes the hero, headline, ticker, sentiment,
  // sources count, and brand chrome at the correct 1200x630. Falling
  // back to the raw hero PNG only if the route is unavailable.
  const image = `${siteConfig.url}/news/${slug}/opengraph-image`;
  const publishedSeconds = take.publishedAt?.seconds;
  const publishedISO =
    typeof publishedSeconds === "bigint"
      ? new Date(Number(publishedSeconds) * 1000).toISOString()
      : typeof publishedSeconds === "number"
        ? new Date(publishedSeconds * 1000).toISOString()
        : undefined;

  return {
    // Absolute: the headline alone, without the root template's
    // " | Shorted" or a " — Shorted Take" qualifier. Google names the site
    // beside every result, and the brand pushed the headline past the width
    // results show. The social titles keep the full headline.
    title: { absolute: takeTitle(take.headline) },
    description,
    openGraph: {
      title: take.headline,
      description,
      url,
      siteName: siteConfig.name,
      type: "article",
      locale: "en_AU",
      publishedTime: publishedISO,
      authors: ["Shorted"],
      tags: take.stockCode ? [take.stockCode, "ASX", "Short selling"] : ["ASX", "Short selling"],
      images: [{ url: image, width: 1200, height: 630, alt: take.headline }],
    },
    twitter: {
      card: "summary_large_image",
      title: take.headline,
      description,
      images: [image],
      site: "@shorted___",
      creator: "@shorted___",
    },
    alternates: {
      canonical: url,
      languages: {
        "en-AU": url,
        en: url,
        "x-default": url,
      },
    },
  };
}

export default async function ShortedTakePage({ params }: Params) {
  const { slug } = await params;
  const take = await loadTake(slug);
  if (!take) return notFound();

  const { url, publishedISO, description, stock, newsArticleSchema, breadcrumbItems } =
    await describeTake(take, slug);

  return (
    <DashboardLayout>
      <LLMMeta
        title={take.headline}
        description={description}
        url={url}
        lastUpdated={publishedISO ? publishedISO : undefined}
        dataSource="ASIC short-position data + verified Australian news publishers"
      />
      <BreadcrumbStructuredData items={breadcrumbItems} />
      <JsonLd data={newsArticleSchema} />

      <div className="mx-auto max-w-4xl px-4 py-8">
        <Breadcrumbs items={breadcrumbItems} className="mb-6" />

        <ArticleHeader
          take={take}
          stockContext={
            take.stockCode
              ? {
                  stockCode: take.stockCode,
                  companyName: formatCompanyName(stock?.name, take.stockCode),
                  percentageShorted: stock?.percentageShorted ?? null,
                }
              : undefined
          }
        />

        {/* Drop cap is applied inside the body renderers (see drop-cap.ts) —
            the three render paths nest their first paragraph differently. */}
        <article className="mx-auto mb-12 max-w-2xl">
          <TakeText take={take} />
        </article>

        {take.sourceUrl ? (
          <footer className="mx-auto max-w-2xl rounded-lg border border-border bg-muted/30 p-5 text-sm">
            <div className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">
              Source
            </div>
            <div>
              Originally reported by{" "}
              <a
                href={safeExternalHref(take.sourceUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary hover:underline"
              >
                {take.sourceName || take.sourceUrl}
              </a>
              . This Shorted Take is editorial commentary, not the original
              article.
            </div>
          </footer>
        ) : null}

        <div className="mx-auto mt-8 max-w-2xl text-xs italic leading-relaxed text-muted-foreground">
          Not financial advice. Sourced from official ASIC short-position data
          and public news reports.
        </div>

        {take.stockCode ? (
          <TakeRelated stockCode={take.stockCode} excludeSlug={slug} />
        ) : null}
      </div>
    </DashboardLayout>
  );
}
