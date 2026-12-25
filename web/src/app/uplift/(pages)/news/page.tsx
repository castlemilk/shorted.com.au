import { Suspense } from "react";
import "~/styles/uplift/reading.css";
import { getNewsIndex } from "~/app/news/news-index";
import { metadata as current } from "~/app/news/page";
import { FEATURED } from "~/@/components/news/masthead/featured";
import { NewsCard } from "~/@/components/news/news-card";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Section } from "~/@/components/uplift/primitives";
import { LeadCard } from "~/@/components/uplift/reading/cards";
import {
  Desks,
  LeadTake,
  MostShortedNow,
  TakeRows,
  Wire,
} from "~/@/components/uplift/reading/news-parts";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/news` in the uplift. The current one is app/news/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "ASX News & Short Selling Sentiment | Shorted.com.au",
});

// As app/news/page.tsx: expired when the aggregator stores articles or a take is published.
export const revalidate = 86400;

export default async function NewsPage() {
  const { leadTake, newsHero, secondaryTakes, grouped, itemList } = await getNewsIndex();
  const featured = FEATURED[0];
  const wire = Object.keys(grouped).length > 0;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData items={[{ label: "News", href: "/news" }]} />
      <JsonLd data={itemList} />
      <LLMMeta
        title="ASX News & Sentiment Hub"
        description="Latest news on Australian stocks with AI-classified sentiment, aggregated from multiple Australian financial publications."
        keywords={["ASX news", "stock market news Australia", "short selling news", "ASX sentiment"]}
        dataSource="RSS feeds + Gemini sentiment"
        dataFrequency="hourly"
        requiresAuth={false}
      />

      <PageHead
        kicker="Shorted newsroom"
        title="ASX market news and short selling analysis"
        lead={new Date().toLocaleDateString("en-AU", {
          timeZone: "Australia/Sydney",
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
        actions={
          <ButtonLink href="/reports" icon="report">
            Reports
          </ButtonLink>
        }
      />
      <Suspense fallback={null}>
        <MostShortedNow />
      </Suspense>

      {leadTake ? (
        <LeadTake take={leadTake} />
      ) : newsHero ? (
        <div className="sh-kept">
          <NewsCard article={newsHero} variant="hero" />
        </div>
      ) : (
        <p>No news available right now. Check back in a few minutes.</p>
      )}

      {(secondaryTakes.length > 0 || wire) && (
        <div className={secondaryTakes.length > 0 && wire ? "sh-rd-news" : undefined}>
          {secondaryTakes.length > 0 && (
            <Section id="stories" title="More from the newsroom">
              <TakeRows takes={secondaryTakes} />
            </Section>
          )}
          {wire && (
            <Section id="wire" title="The wire" sub="Headlines from other publishers.">
              <Wire groups={grouped} />
            </Section>
          )}
        </div>
      )}

      {featured && (
        <LeadCard
          id="featured"
          href={featured.href}
          kicker={featured.kicker}
          title={featured.headline}
          text={featured.standfirst}
          cover={featured.image}
          eager={false}
          foot={featured.meta?.map((fact) => <span key={fact}>{fact}</span>)}
        />
      )}

      <Desks />
    </main>
  );
}
