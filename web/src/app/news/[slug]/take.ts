import { siteConfig } from "~/@/config/site";
import { beatFromByline } from "~/@/components/news/masthead/shared";
import { formatCompanyName } from "~/@/lib/company-name";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { getEditorialTakeOrNotFound } from "~/app/actions/getEditorialTake";
import { getStock } from "~/app/actions/getStock";
import { NotFoundError } from "~/app/actions/withRetry";
import { type GetEditorialTakeResponse } from "~/gen/shorts/v1alpha1/news_pb";

type Take = NonNullable<GetEditorialTakeResponse["take"]>;

/**
 * The take, split by cause (loadStockOrFail's rule). Undefined for a slug the
 * API does not know, which is a 404. A failed read THROWS: ISR caches whatever
 * a regeneration renders, so answering it with notFound() put a 404 and a
 * noindex "Take not found" title in place of a live take for 600 s, where a
 * failed regeneration keeps serving the last good page. generateMetadata and
 * the page make the same call, so React's cache reads once. Any other error
 * propagates untouched.
 */
export async function loadTake(slug: string): Promise<GetEditorialTakeResponse["take"]> {
  let resp: GetEditorialTakeResponse | undefined;
  try {
    resp = await getEditorialTakeOrNotFound(slug);
  } catch (err) {
    if (err instanceof NotFoundError) return undefined;
    throw err;
  }
  if (!resp) {
    throw new Error(
      `editorial take transiently unavailable for ${slug}; failing the ISR render instead of caching a 404`,
    );
  }
  return resp.take;
}

/**
 * An MDX component or HTML tag, opening, closing or self-closing. Quoted
 * attribute values may hold a ">" (`<Stat context="a > b" />`).
 */
const MARKUP_TAG = /<\/?[A-Za-z][^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*\/?>/g;

/**
 * Build a short, social-share-friendly description from the body. The
 * raw body_md contains [ref-N]/[report-N] citation markers, Markdown links
 * and tokens, MDX components, and is multiple paragraphs — none of which are
 * useful in a 155-char SERP preview. We strip everything, take the first
 * paragraph with text left in it (the editorial hook; an MDX body can open
 * with a component block), and truncate at a word boundary if needed.
 *
 * A link keeps its text: eight of the 11 staged takes open with one, and every
 * probed snippet read "[Boss Energy](/shorts/BOE) was…" (2026-10-21).
 */
export function buildDescription(bodyMd: string): string {
  const clean =
    bodyMd
      .split(/\n\s*\n/)
      .map((paragraph) =>
        paragraph
          .replace(/\[(?:ref|report)-\d+\]/g, "") // citation markers
          .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
          .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links keep their text
          .replace(MARKUP_TAG, "") // MDX components, HTML tags
          .replace(/[#*_`>]/g, "") // md tokens
          .replace(/\s+/g, " ")
          .replace(/\s+([.,;:!?])/g, "$1") // a removed marker's space
          .trim(),
      )
      .find((paragraph) => paragraph.length > 0) ?? "";
  // SERP descriptions truncate around 155-160 chars. Trim at word
  // boundary just before that.
  const MAX = 155;
  if (clean.length <= MAX) return clean;
  const cut = clean.slice(0, MAX);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trimEnd() + "…";
}

function toISO(seconds: bigint | number | undefined): string | undefined {
  if (typeof seconds === "bigint") return new Date(Number(seconds) * 1000).toISOString();
  if (typeof seconds === "number") return new Date(seconds * 1000).toISOString();
  return undefined;
}

/** What the page says about a take besides its text: company, address, date and structured data. */
export async function describeTake(take: Take, slug: string) {
  const url = `${siteConfig.url}/news/${slug}`;
  const publishedISO = toISO(take.publishedAt?.seconds);
  // The company the take is about, named as the stock pages name it.
  // TakeRelated below reads the same stock, so React's cache makes this one
  // read; a failed read names it by its code.
  const stock = take.stockCode
    ? await getStock(take.stockCode).catch(() => undefined)
    : undefined;
  const description = buildDescription(take.bodyMd);
  const articleSection = beatFromByline(take.byline);
  const verifiedCitations = (take.citations ?? [])
    .map((c) => safeExternalHref(c.url))
    .filter((u): u is string => Boolean(u));
  const schemaImages = [
    `${siteConfig.url}/news/${slug}/opengraph-image`,
    ...(take.heroImageUrl && safeExternalHref(take.heroImageUrl)
      ? [take.heroImageUrl]
      : []),
  ];
  // Original editorial content — NewsArticle is the highest-value schema on
  // the site. Author/publisher are the Organization (not a fake Person).
  const newsArticleSchema = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: take.headline.slice(0, 110),
    description,
    url,
    mainEntityOfPage: url,
    image: schemaImages,
    ...(articleSection ? { articleSection } : {}),
    ...(take.wordCount && take.wordCount > 0 ? { wordCount: take.wordCount } : {}),
    ...(verifiedCitations.length > 0 ? { citation: verifiedCitations } : {}),
    ...(publishedISO
      ? { datePublished: publishedISO, dateModified: publishedISO }
      : {}),
    author: {
      "@type": "Organization",
      name: "Shorted",
      url: `${siteConfig.url}/about`,
    },
    publisher: {
      "@type": "Organization",
      name: "Shorted",
      url: siteConfig.url,
      logo: {
        "@type": "ImageObject",
        url: siteConfig.logo.url,
        width: siteConfig.logo.width,
        height: siteConfig.logo.height,
      },
    },
    isAccessibleForFree: true,
    inLanguage: "en-AU",
    ...(take.stockCode
      ? {
          about: {
            "@type": "Corporation",
            name: formatCompanyName(stock?.name, take.stockCode),
            tickerSymbol: take.stockCode,
            sameAs: `https://www.asx.com.au/markets/company/${take.stockCode}`,
          },
        }
      : {}),
  };

  const breadcrumbItems = [
    { label: "News", href: "/news" },
    ...(take.stockCode
      ? [{ label: take.stockCode, href: `/shorts/${take.stockCode}/news` }]
      : []),
    { label: take.headline, href: `/news/${slug}` },
  ];

  return { url, publishedISO, description, stock, newsArticleSchema, breadcrumbItems };
}
