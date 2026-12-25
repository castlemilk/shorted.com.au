import "~/styles/uplift/reading.css";
import { metadata as current } from "~/app/faq/page";
import { faqCategories } from "~/app/faq/questions";
import {
  BreadcrumbListSchema,
  FAQStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { PageHead } from "~/@/components/uplift/page/page-head";
import {
  Callout,
  Disclosure,
  IconTile,
  RowList,
  Section,
} from "~/@/components/uplift/primitives";
import { Article } from "~/@/components/uplift/reading/article";
import { siteConfig } from "~/@/config/site";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/faq` in the uplift. The current one is app/faq/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Short Selling FAQ" });

export default function FaqPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "FAQ", url: `${siteConfig.url}/faq` },
        ]}
      />
      <FAQStructuredData faqs={faqCategories.flatMap(({ faqs }) => faqs)} />

      <Article
        contents={faqCategories.map(({ id, title }) => ({ id, text: title }))}
        head={
          <PageHead
            kicker="Help"
            title="Frequently asked questions"
            lead="Everything you need to know about short selling and Shorted.com.au. Find answers to common questions about ASX short selling, ASIC short position data, and how to use our platform effectively."
          />
        }
      >
        {faqCategories.map(({ id, title, description, faqs }) => (
          <Section key={id} id={id} title={title} sub={`${description}. ${faqs.length} questions.`}>
            <div>
              {faqs.map(({ question, answer }) => (
                <Disclosure key={question} title={question}>
                  <p>{answer}</p>
                </Disclosure>
              ))}
            </div>
          </Section>
        ))}

        <Section id="still-asking" title="Still have questions?">
          <RowList
            label="Where to look next"
            rows={[
              {
                key: "learn",
                href: "/learn",
                title: "Educational guides",
                meta: "In-depth tutorials on short selling concepts",
                lead: <IconTile name="learn" size="sm" />,
              },
              {
                key: "glossary",
                href: "/glossary",
                title: "Glossary",
                meta: "Key terms and definitions explained",
                lead: <IconTile name="docs" size="sm" />,
              },
              {
                key: "about",
                href: "/about",
                title: "About us",
                meta: "Learn more about Shorted.com.au",
                lead: <IconTile name="info" size="sm" />,
              },
            ]}
          />
        </Section>

        <Callout kicker="Contact" title="Can’t find what you’re looking for?">
          <p>
            We&apos;re constantly improving our FAQ. If you have a question that isn&apos;t answered
            here, let us know and we&apos;ll add it.
          </p>
          <p className="sh-actions">
            <a href={`mailto:${siteConfig.contact.email}`} className="sh-btn sh-btn--primary sh-btn--md">
              Contact us
            </a>
          </p>
        </Callout>
      </Article>
    </main>
  );
}
