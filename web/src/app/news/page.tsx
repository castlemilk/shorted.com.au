import { type Metadata } from "next";
import Link from "next/link";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { NewsCard } from "~/@/components/news/news-card";
import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { MastheadHeader } from "~/@/components/news/masthead/masthead-header";
import { MarketPulse } from "~/@/components/news/masthead/market-pulse";
import { FeaturedStory } from "~/@/components/news/masthead/featured-story";
import { FEATURED } from "~/@/components/news/masthead/featured";
import { LeadStory } from "~/@/components/news/masthead/lead-story";
import { StoryStack } from "~/@/components/news/masthead/story-stack";
import { WireList } from "~/@/components/news/masthead/wire-list";
import { JsonLd } from "~/@/components/seo/json-ld";
import { getNewsIndex } from "./news-index";

export const metadata: Metadata = {
  // Root layout applies `%s | Shorted` template — don't include the suffix here.
  title: "ASX News & Short Selling Sentiment",
  description:
    "Australian stock market news with sentiment analysis. Track ASX short-selling-driven stories, price-sensitive announcements, and editorial coverage from Stockhead, Motley Fool, Kalkine and more.",
  keywords: [
    "ASX news",
    "Australian stock market news",
    "ASX short selling news",
    "stock market sentiment",
    "ASX price sensitive announcements",
    "Australian stocks news today",
  ],
  openGraph: {
    title: "ASX News & Short Selling Sentiment",
    description:
      "Latest ASX news with sentiment analysis. Track stories, announcements and short-selling coverage from Australian sources.",
    url: `${siteConfig.url}/news`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    card: "summary_large_image",
    title: "ASX News & Short Selling Sentiment",
    description:
      "Latest ASX news with sentiment analysis from Australian sources.",
    site: "@shorted___",
    creator: "@shorted___",
  },
  alternates: {
    canonical: `${siteConfig.url}/news`,
    languages: {
      "en-AU": `${siteConfig.url}/news`,
      "en": `${siteConfig.url}/news`,
      "x-default": `${siteConfig.url}/news`,
    },
  },
};

// Event-driven ISR: 24h safety net. News is busted on-demand when the aggregator
// stores new articles / the sync runs / a take is published
// (POST /api/revalidate?path=/news or ?tag=news-index).
export const revalidate = 86400;

export default async function NewsIndexPage() {
  const { leadTake, newsHero, secondaryTakes, grouped, itemList } = await getNewsIndex();

  const breadcrumbItems = [{ label: "News", href: "/news" }];

  return (
    <DashboardLayout>
      <BreadcrumbStructuredData items={breadcrumbItems} />
      <JsonLd data={itemList} />
      <LLMMeta
        title="ASX News & Sentiment Hub"
        description="Latest news on Australian stocks with AI-classified sentiment, aggregated from multiple Australian financial publications."
        keywords={[
          "ASX news",
          "stock market news Australia",
          "short selling news",
          "ASX sentiment",
        ]}
        dataSource="RSS feeds + Gemini sentiment"
        dataFrequency="hourly"
        requiresAuth={false}
      />

      <Breadcrumbs items={breadcrumbItems} />

      <div className="mx-auto max-w-7xl space-y-8">
        <MastheadHeader />
        <MarketPulse />

        {FEATURED[0] ? <FeaturedStory item={FEATURED[0]} priority /> : null}

        {leadTake ? (
          <LeadStory take={leadTake} />
        ) : newsHero ? (
          <NewsCard article={newsHero} variant="hero" />
        ) : (
          <p className="rounded-lg border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
            No news available right now — check back in a few minutes.
          </p>
        )}

        <div className="grid gap-10 lg:grid-cols-[2fr,1fr]">
          <StoryStack takes={secondaryTakes} />
          <WireList groups={grouped} />
        </div>

        <nav
          aria-label="Explore Shorted data desks"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-6 font-mono text-xs text-muted-foreground"
        >
          <span className="uppercase tracking-wider">Desks:</span>
          <Link href="/squeeze-radar" prefetch={false} className="text-primary hover:underline">
            Squeeze Radar
          </Link>
          <Link href="/capital-raisings" prefetch={false} className="text-primary hover:underline">
            Capital Raisings
          </Link>
          <Link href="/short-flow" prefetch={false} className="text-primary hover:underline">
            T+1 Short Flow
          </Link>
          <Link href="/cash-runway" prefetch={false} className="text-primary hover:underline">
            Cash Runway
          </Link>
          <Link href="/reports" prefetch={false} className="hover:text-foreground hover:underline">
            Weekly &amp; Monthly Reports
          </Link>
          <Link href="/blog" prefetch={false} className="hover:text-foreground hover:underline">
            Blog &amp; Analysis
          </Link>
        </nav>
      </div>
    </DashboardLayout>
  );
}
