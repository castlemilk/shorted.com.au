import { notFound } from "next/navigation";
import "~/styles/uplift/reading.css";
import { generateMetadata as current } from "~/app/glossary/[term]/page";
import { TermStructuredData } from "~/app/glossary/structured-data";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Callout, RowList, Section, TextLink } from "~/@/components/uplift/primitives";
import { Article, ArticleText } from "~/@/components/uplift/reading/article";
import { siteConfig } from "~/@/config/site";
import { getCategoryForTerm, getRelatedTerms, getTermBySlug } from "~/@/data/glossary-terms";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/glossary/[term]` in the uplift. The current one is app/glossary/[term]/page.tsx. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), {
    alt: "ASX Short Selling Glossary — Shorted.com.au",
  });
}

// As app/glossary/[term]/page.tsx: the terms change only with a release.
export const revalidate = false;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ term: string }> {
  return [];
}

export default async function TermPage({ params }: { params: Promise<{ term: string }> }) {
  const { term: slug } = await params;
  const term = getTermBySlug(slug);
  if (!term) notFound();
  const related = getRelatedTerms(term);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Glossary", url: `${siteConfig.url}/glossary` },
          { name: term.term, url: `${siteConfig.url}/glossary/${slug}` },
        ]}
      />
      <TermStructuredData term={term} />

      <Article
        head={
          <PageHead
            crumbs={[{ label: "Glossary", href: "/glossary" }, { label: term.term }]}
            kicker={getCategoryForTerm(term.term) ?? "General"}
            title={term.term}
            lead={term.definition}
          />
        }
      >
        {term.details && term.details.length > 0 && (
          <Section id="understanding" title={`Understanding ${term.term}`}>
            <ArticleText>
              {term.details.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </ArticleText>
          </Section>
        )}

        {term.dataLinks && term.dataLinks.length > 0 && (
          <Section id="in-the-data" title="See it in the data">
            <RowList
              label={`${term.term} in the data`}
              rows={term.dataLinks.map(({ href, label }) => ({ key: href, href, title: label }))}
            />
          </Section>
        )}

        {related.length > 0 && (
          <Section id="related" title="Related terms">
            <RowList
              label="Related terms"
              rows={related.map((other) => ({
                key: other.slug,
                href: `/glossary/${other.slug}`,
                title: other.term,
                meta: other.definition,
              }))}
            />
          </Section>
        )}

        <Callout kicker="In use" title="See short selling in action">
          <p>Explore real-time ASIC short position data for ASX stocks.</p>
          <p className="sh-actions">
            <ButtonLink href="/top" variant="primary" iconRight="arrow-right">
              View top shorted stocks
            </ButtonLink>
          </p>
        </Callout>
        <p>
          <TextLink href="/glossary">Back to the glossary</TextLink>
        </p>
      </Article>
    </main>
  );
}
