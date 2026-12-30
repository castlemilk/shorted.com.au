import type { Metadata } from "next";
import { Suspense } from "react";
import "~/styles/uplift/lists.css";
import "~/styles/uplift/home.css";
import "~/styles/uplift/landing.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { BrowseByIndustry } from "~/app/browse-by-industry";
import { LatestFromBlog } from "~/app/latest-from-blog";
import { ShortFlowNarrative } from "~/app/short-flow-narrative";
import { HOMEPAGE_FAQS } from "~/@/components/home/homepage-faq";
import { FeaturedStory } from "~/@/components/news/masthead/featured-story";
import { FEATURED } from "~/@/components/news/masthead/featured";
import { PremiumUpsellBanner } from "~/@/components/premium/premium-upsell-banner";
import {
  DatasetStructuredData,
  EnhancedOrganizationSchema,
  FAQStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { BreakingNewsBanner } from "~/@/components/ui/breaking-news-banner-loader";
import { shortDate } from "~/@/components/uplift/format";
import { PremiumOffer } from "~/@/components/uplift/offers";
import { RankingsTable } from "~/@/components/uplift/home/rankings-table";
import { HomeRanking } from "~/@/components/uplift/home/home-ranking";
import { HomeTop } from "~/@/components/uplift/home/home-top";
import {
  ButtonLink,
  Callout,
  Disclosure,
  Section,
  TextLink,
} from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { brandImages } from "~/@/lib/seo/brand-images";
import { ASIC_DELAY } from "~/@/lib/stocks/short-explanations";
import { homeShorts } from "./_home/home-data";
import { MarketMoves, NewsAndReports } from "./_home/stories";
import { WeeklyStory } from "./_home/weekly-story";
import { ProductTiles } from "./_home/product-tiles";

/**
 * The home page in the new look, served at "/" to a visitor with the `web-ui-uplift` flag.
 * The current one is app/page.tsx. Its search copy, structured data and links are all here,
 * so the two can trade places without a search engine losing anything.
 */

// As app/page.tsx: refreshed by the daily ASIC sync, with a day as the backstop.
export const revalidate = 86400;

// The same as app/page.tsx, which page.test.tsx checks. Not imported from it: that would put
// everything the current page draws into this page's bundle.
export const metadata: Metadata = {
  title: { absolute: siteConfig.fullTitle },
  description: siteConfig.description,
  keywords: siteConfig.keywords,
  openGraph: {
    title: siteConfig.socialTitle,
    description: siteConfig.description,
    url: siteConfig.url,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
    images: [
      {
        url: siteConfig.ogImage,
        width: 1200,
        height: 630,
        alt: "Shorted - Official ASIC Short Position Data for ASX Stocks",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    site: siteConfig.twitterHandle,
    creator: siteConfig.twitterHandle,
    title: siteConfig.socialTitle,
    description: siteConfig.description,
    images: [siteConfig.ogImage],
  },
  alternates: {
    canonical: siteConfig.url,
    languages: {
      "en-AU": siteConfig.url,
      "x-default": siteConfig.url,
    },
  },
};

export default async function UpliftHomePage() {
  const shorts = await homeShorts();
  const { asOf, asicAsOf, lastGood, rows, stocks, leaveOut, story, facts, reported } = shorts;
  // A retry or a saved ranking must not hold the normal day-long window (app/page.tsx).
  if (rows.length === 0 || lastGood) await bailOnEmptyRender();
  const reportDate = asOf ? shortDate(asOf, true) : "";

  return (
    <main id="content" className="sh-home">
      <DatasetStructuredData
        datasetInfo={{
          name: "ASIC Short Position Data for ASX Stocks",
          description:
            "Short selling positions for ASX-listed securities, compiled from ASIC daily short position reports with historical coverage from June 2010.",
          dateModified: asicAsOf?.toISOString(),
        }}
      />
      <EnhancedOrganizationSchema />
      <LLMMeta
        title="Most Shorted ASX Stocks — Official ASIC Short Selling Data"
        description="Track short selling positions on the ASX using official ASIC data. Free daily updates, interactive charts, industry heatmaps, and analysis of the most shorted Australian stocks."
        keywords={[
          "ASIC short position data",
          "ASX short positions",
          "most shorted ASX stocks",
          "short selling Australia",
          "ASX short interest",
        ]}
        dataSource="ASIC"
        dataFrequency="daily"
        content="homepage"
        image={brandImages}
      />

      <HomeTop story={story} />
      <HomeRanking
        initialRows={rows}
        initialStocks={stocks}
        facts={facts}
        leaveOut={leaveOut}
        reported={reported}
        asOf={asOf}
      />

      <div className="sh-page">
      <div className="sh-reuse">
        <BreakingNewsBanner />
        <PremiumUpsellBanner />
      </div>

      <Suspense fallback={null}>
        <WeeklyStory />
      </Suspense>

      <Suspense fallback={null}>
        <MarketMoves />
      </Suspense>

      <Suspense fallback={null}>
        <NewsAndReports />
      </Suspense>

      <ProductTiles />

      <div className="sh-reuse">
        <Suspense fallback={null}>
          <BrowseByIndustry />
        </Suspense>
      </div>

      {FEATURED[0] && <FeaturedStory item={FEATURED[0]} />}

      <div className="sh-reuse">
        <LatestFromBlog />
      </div>

      <div className="sh-reuse sh-reuse--prose">
        <Suspense fallback={null}>
          <ShortFlowNarrative />
        </Suspense>
      </div>

      <PremiumOffer>
        <Callout kicker="Shorted Premium" title="Get an alert when a short position moves">
          <p>
            Premium adds email alerts on any stock, AI chat and exports without a monthly limit.
          </p>
          <p className="sh-callout-actions">
            <ButtonLink href="/pricing" variant="primary" iconRight="arrow-right">
              See Premium
            </ButtonLink>
          </p>
        </Callout>
      </PremiumOffer>

      <Section id="questions" title="Short selling on the ASX: common questions">
        <FAQStructuredData
          faqs={HOMEPAGE_FAQS.map(({ question, answer }) => ({ question, answer }))}
        />
        <div>
          {HOMEPAGE_FAQS.map((faq) => (
            <Disclosure key={faq.question} title={<h3>{faq.question}</h3>}>
              <p>{faq.answer}</p>
              {faq.guide && (
                <TextLink href={faq.guide}>Read the full guide to shorting the ASX</TextLink>
              )}
            </Disclosure>
          ))}
          <Disclosure title={<h3>Where the data comes from</h3>} meta="Official ASIC reports">
            <p>
              All short position data is sourced directly from ASIC (Australian Securities and
              Investments Commission) daily reports. We track over 4,500 ASX-listed securities with
              historical data from 2010 to present: the top 100 short positions on the ASX, with
              interactive historical charts and industry sector breakdowns.
            </p>
          </Disclosure>
          <Disclosure title={<h3>What the ASIC position date means</h3>} meta="T+4 reporting delay">
            <p>{ASIC_DELAY}</p>
          </Disclosure>
          <Disclosure title={<h3>What you can do here</h3>} meta="Charts, screeners and reports">
            <p>
              Everything you need to track shorting on the ASX: official ASIC short selling data,
              updated daily with a four trading day (T+4) delay. Follow the most shorted ASX stocks,
              short interest trends and industry heatmaps.
            </p>
            <p>
              View interactive historical charts, industry heatmaps, and weekly reports. Screen
              stocks by short interest, days to cover, director trades, and news sentiment. Track
              short interest trends, identify heavily shorted companies, and monitor bearish
              sentiment across the Australian market.
            </p>
          </Disclosure>
          {stocks.length > 0 && <RankingsTable stocks={stocks} asOf={reportDate} />}
        </div>
        <p className="sh-section-sub">
          Go deeper:{" "}
          <TextLink href="/statistics">
            ASX short selling statistics and total dollars shorted
          </TextLink>
          , <TextLink href="/scans">daily short interest scans</TextLink>, the{" "}
          <TextLink href="/strategies">strategy-driven stock picker</TextLink>, the{" "}
          <TextLink href="/top">top 100 most shorted ASX stocks</TextLink>, or the{" "}
          <TextLink href="/shorts">full list of ASX short positions</TextLink>.
        </p>
        <p className="sh-section-sub">
          New to this?{" "}
          <TextLink href="/learn">Learn how short selling works on the ASX</TextLink>, keep the{" "}
          <TextLink href="/glossary">short selling glossary</TextLink> handy, then read the{" "}
          <TextLink href="/reports/weekly">weekly ASX short selling reports</TextLink>. More answers
          are in the <TextLink href="/faq">short selling FAQ</TextLink>.
        </p>
      </Section>
      </div>
    </main>
  );
}
