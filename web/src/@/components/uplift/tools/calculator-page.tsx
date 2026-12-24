import type { ReactNode } from "react";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { siteConfig } from "~/@/config/site";
import {
  CALCULATOR_PAGES,
  type CalculatorPageCopy,
  type CalculatorSlug,
} from "~/app/calculators/calculator-pages";
import type { IconName } from "../icons";
import { PageHead } from "../page/page-head";
import { ButtonLink, Disclosure, IconTile, Section, TextLink } from "../primitives";

/** What every calculator page has around its calculator. */

const CALCULATORS: Record<CalculatorSlug, { name: string; says: string; icon: IconName }> = {
  "short-squeeze": {
    name: "Short squeeze",
    says: "How long short sellers would need to buy back, and what a price rise costs them.",
    icon: "squeeze",
  },
  "reverse-dcf": {
    name: "Reverse DCF",
    says: "The growth that today’s share price already assumes.",
    icon: "calculator",
  },
  "portfolio-stress-test": {
    name: "Portfolio stress test",
    says: "How much of what you hold is a crowded short.",
    icon: "portfolio",
  },
  "dislocation-matrix": {
    name: "Dislocation matrix",
    says: "Where short sellers and the share price disagree.",
    icon: "grid",
  },
};

/** Links to the calculators' own pages, but for the one being read. */
export function CalculatorLinks({ except, title }: { except?: CalculatorSlug; title: string }) {
  const slugs = (Object.keys(CALCULATORS) as CalculatorSlug[]).filter((slug) => slug !== except);
  return (
    <Section id="calculator-links" title={title}>
      <ul className="sh-tools-cards">
        {slugs.map((slug) => (
          <li key={slug} className="sh-card">
            <IconTile name={CALCULATORS[slug].icon} />
            <div>
              <h3>
                <TextLink href={`/calculators/${slug}`}>{CALCULATORS[slug].name}</TextLink>
              </h3>
              <p>{CALCULATORS[slug].says}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** One calculator's page: its structured data, heading, calculator, questions and links on. */
export function CalculatorPage({
  slug,
  crumb,
  title,
  lead,
  action,
  meta,
  children,
}: {
  slug: CalculatorSlug;
  /** Its name in the structured data's trail, as on the current page. */
  crumb: string;
  title: string;
  lead: ReactNode;
  /** The live page this calculator goes with. */
  action?: { href: string; label: string };
  meta: { keywords: string[]; dataSource: string; lastUpdated?: string };
  children: ReactNode;
}) {
  const page: CalculatorPageCopy = CALCULATOR_PAGES[slug];
  return (
    <main id="content" className="sh-page sh-page--flat sh-tools">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Calculators", url: `${siteConfig.url}/calculators` },
          { name: crumb, url: page.url },
        ]}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: page.title,
          url: page.url,
          applicationCategory: "FinanceApplication",
          operatingSystem: "Any",
          description: page.description,
          offers: { "@type": "Offer", price: "0", priceCurrency: "AUD" },
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: page.faqs.map(({ q, a }) => ({
            "@type": "Question",
            name: q,
            acceptedAnswer: { "@type": "Answer", text: a },
          })),
        }}
      />
      <LLMMeta
        title={page.title}
        description={page.description}
        url={page.url}
        dataFrequency="daily"
        {...meta}
      />
      <PageHead
        crumbs={[{ label: "Calculators", href: "/calculators" }, { label: CALCULATORS[slug].name }]}
        kicker="Calculator"
        title={title}
        lead={lead}
        actions={
          action && (
            <ButtonLink href={action.href} iconRight="arrow-right">
              {action.label}
            </ButtonLink>
          )
        }
      />
      {children}
      <Section id="calculator-questions" title="Questions">
        <div>
          {page.faqs.map(({ q, a }, index) => (
            <Disclosure key={q} title={q} open={index === 0}>
              <p>{a}</p>
            </Disclosure>
          ))}
        </div>
      </Section>
      <CalculatorLinks except={slug} title="Other calculators" />
      <div className="sh-kept">
        <DigestSubscribeStrip context="calculators" />
      </div>
    </main>
  );
}
