import "~/styles/uplift/reading.css";
import { articles } from "~/app/learn/articles";
import { metadata as current } from "~/app/learn/page";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { RowList, Section, IconTile } from "~/@/components/uplift/primitives";
import { Cards, ReadingCard } from "~/@/components/uplift/reading/cards";
import { siteConfig } from "~/@/config/site";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/learn` in the uplift. The current one is app/learn/page.tsx. */

export const metadata = withShareImage(current, { alt: "Learn Short Selling on the ASX" });

export default function LearnPage() {
  const beginner = articles.filter(({ level }) => level === "Beginner").length;
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Learn", url: `${siteConfig.url}/learn` },
        ]}
      />
      <LLMMeta
        title="Learn Short Selling - Educational Guides & Tutorials"
        description="Free educational guides on ASX short selling. Learn about ASIC reporting, T+4 delay, short squeezes, and how to read short interest data."
        keywords={[
          "learn short selling",
          "short selling guide",
          "ASX short selling tutorial",
          "ASIC short position guide",
        ]}
        dataSource="ASIC"
        dataFrequency="static"
      />

      <PageHead
        kicker="Learn"
        title="Learn short selling"
        lead={
          <>
            Free educational guides for ASX investors. Whether you&apos;re new to short selling or
            looking to deepen your understanding, our educational content covers everything from
            basics to advanced strategies.
          </>
        }
        art="learn"
      />

      <Section
        id="guides"
        title="All guides"
        sub={`${articles.length} guides, ${beginner} of them for beginners. Free, always.`}
      >
        <Cards label="Guides" size="two">
          {articles.map((article) => (
            <ReadingCard
              key={article.slug}
              href={`/learn/${article.slug}`}
              title={article.title}
              kicker={`${article.level} · ${article.readTime}`}
              foot={
                <ul className="sh-rd-topics" aria-label="Topics">
                  {article.topics.map((topic) => (
                    <li key={topic} className="sh-badge sh-badge--neutral">
                      {topic}
                    </li>
                  ))}
                </ul>
              }
            >
              <p>{article.description}</p>
            </ReadingCard>
          ))}
        </Cards>
      </Section>

      <Section id="look-up" title="Related resources">
        <RowList
          label="Related resources"
          rows={[
            {
              key: "glossary",
              href: "/glossary",
              title: "Short selling glossary",
              meta: "Key terms and definitions",
              lead: <IconTile name="docs" size="sm" />,
            },
            {
              key: "top",
              href: "/top",
              title: "Top 100 shorted stocks",
              meta: "Apply your knowledge",
              lead: <IconTile name="list" size="sm" />,
            },
          ]}
        />
      </Section>
    </main>
  );
}
