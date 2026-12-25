import { siteConfig } from "~/@/config/site";
import { glossaryTerms } from "~/@/data/glossary-terms";
import { JsonLd } from "~/@/components/seo/json-ld";

// DefinedTermSet structured data
export function GlossaryStructuredData() {
  const terms = glossaryTerms.flatMap((category) =>
    category.terms.map((t) => ({
      "@type": "DefinedTerm",
      name: t.term,
      description: t.definition,
      inDefinedTermSet: `${siteConfig.url}/glossary`,
    }))
  );

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "DefinedTermSet",
    "@id": `${siteConfig.url}/glossary`,
    name: "Short Selling Glossary",
    description:
      "Comprehensive glossary of short selling terms and definitions for ASX investors",
    hasDefinedTerm: terms,
  };

  return (
    <JsonLd data={structuredData} />
  );
}

export function TermStructuredData({ term }: { term: { term: string; definition: string; slug: string } }) {
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "DefinedTerm",
    name: term.term,
    // Concise by design: the long-form `details` text belongs in the page
    // body, not in the schema description.
    description: term.definition,
    inDefinedTermSet: {
      "@type": "DefinedTermSet",
      "@id": `${siteConfig.url}/glossary`,
      name: "Short Selling Glossary",
    },
    url: `${siteConfig.url}/glossary/${term.slug}`,
  };

  return (
    <JsonLd data={structuredData} />
  );
}
