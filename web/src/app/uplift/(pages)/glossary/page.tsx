import "~/styles/uplift/reading.css";
import { metadata as current } from "~/app/glossary/page";
import { GlossaryStructuredData } from "~/app/glossary/structured-data";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Callout, Section, TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { glossaryTerms } from "~/@/data/glossary-terms";
import { createSlug } from "~/@/lib/industry-slug";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/glossary` in the uplift. The current one is app/glossary/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Short Selling Glossary" });

/** The address the current page gives a group, so links to it still land. */
const groupId = (category: string) => category.toLowerCase().replace(/\s+/g, "-");

export default function GlossaryPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Glossary", url: `${siteConfig.url}/glossary` },
        ]}
      />
      <GlossaryStructuredData />
      <LLMMeta
        title="Short Selling Glossary - Key Terms & Definitions"
        description="Comprehensive glossary of short selling terms and definitions for ASX investors."
        keywords={[
          "short selling glossary",
          "short interest definition",
          "ASX trading terms",
          "ASIC short position terms",
        ]}
        dataSource="ASIC"
        dataFrequency="static"
      />

      <PageHead
        kicker="Learn"
        title="Short selling glossary"
        lead="Key terms and definitions for understanding ASX short positions"
        actions={
          <ButtonLink href="/learn" icon="learn">
            Guides
          </ButtonLink>
        }
      />
      <nav aria-label="Groups of terms">
        <ul className="sh-rd-pills">
          {glossaryTerms.map(({ category, terms }) => (
            <li key={category}>
              <a href={`#${groupId(category)}`} className="sh-rd-pill">
                {category} <span className="sh-num">{terms.length}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="sh-rd-anchors">
        {glossaryTerms.map(({ category, terms }) => (
          <Section key={category} id={groupId(category)} title={category}>
            <dl className="sh-card sh-rd-terms">
              {terms.map(({ term, slug, definition, related }) => (
                <div key={slug} id={slug}>
                  <dt>
                    <TextLink href={`/glossary/${slug}`}>{term}</TextLink>
                  </dt>
                  <dd>
                    <p>{definition}</p>
                    {related.length > 0 && (
                      <p>
                        Related:{" "}
                        {related.map((name, index) => (
                          <span key={name}>
                            {index > 0 && ", "}
                            <TextLink href={`/glossary/${createSlug(name)}`}>{name}</TextLink>
                          </span>
                        ))}
                      </p>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        ))}
      </div>

      <Callout kicker="In use" title="Ready to track short positions?">
        <p>Explore real-time ASIC short position data for ASX stocks.</p>
        <p className="sh-actions">
          <ButtonLink href="/top" variant="primary" iconRight="arrow-right">
            View top shorted stocks
          </ButtonLink>
        </p>
      </Callout>
    </main>
  );
}
