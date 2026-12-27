import type { Metadata } from "next";
import { Suspense } from "react";
import "~/styles/uplift/lists.css";
import "~/styles/uplift/home.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { BrowseByIndustry } from "~/app/browse-by-industry";
import { LatestFromBlog } from "~/app/latest-from-blog";
import { ShortFlowNarrative } from "~/app/short-flow-narrative";
import { HOMEPAGE_FAQS } from "~/@/components/home/homepage-faq";
import { AsicDataFreshness } from "~/@/components/home/asic-data-freshness";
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
import { shortDate, signed, fixed } from "~/@/components/uplift/format";
import { PremiumOffer } from "~/@/components/uplift/offers";
import { MoversCard } from "~/@/components/uplift/home/movers";
import { RankingsTable } from "~/@/components/uplift/home/rankings-table";
import { ShortList } from "~/@/components/uplift/home/short-list";
import { ShortsMap } from "~/@/components/uplift/home/shorts-map";
import { FigureStrip, type Figure } from "~/@/components/uplift/figure-strip";
import {
  ButtonLink,
  Callout,
  Disclosure,
  Section,
  TextLink,
} from "~/@/components/uplift/primitives";
import { SearchButton } from "~/@/components/uplift/search/search-button";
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

type Shorts = Awaited<ReturnType<typeof homeShorts>>;

/** Only the figures there are. A missing one leaves a shorter row, never a blank or a zero. */
function keyFigures({ rows, stocks, aboveTen, reported, moves }: Shorts): Figure[] {
  const top = rows[0];
  const riser = moves.rose[0];
  const figures: Figure[] = [];
  if (top) {
    figures.push({
      label: "Most shorted",
      value: fixed(top.pct, 2),
      unit: "%",
      stock: { code: top.code, name: top.name },
      trend: top.series.values,
      href: `/shorts/${top.code}`,
    });
  }
  if (aboveTen !== null) {
    figures.push({
      label: "10% short or more",
      value: String(aboveTen),
      sub: "stocks",
      logos: stocks.filter(({ pct }) => pct >= 10).map(({ code }) => code),
      href: "/top",
    });
  }
  if (reported) {
    figures.push({
      label: "Positions reported",
      value: reported.toLocaleString("en-AU"),
      sub: "ETFs included",
      href: "/shorts",
    });
  }
  if (riser?.change) {
    figures.push({
      label: "Biggest rise",
      note: "1 month",
      value: signed(riser.change, 2),
      unit: "pp",
      stock: { code: riser.code, name: riser.name },
      trend: riser.series.values,
      href: `/shorts/${riser.code}`,
    });
  }
  return figures;
}

export default async function UpliftHomePage() {
  const shorts = await homeShorts();
  const { asOf, asicAsOf, lastGood, rows, stocks, moves, movesFrom } = shorts;
  // A retry or a saved ranking must not hold the normal day-long window (app/page.tsx).
  if (rows.length === 0 || lastGood) await bailOnEmptyRender();
  const reportDate = asOf ? shortDate(asOf, true) : "";
  const figures = keyFigures(shorts);

  return (
    <main id="content" className="sh-page">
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

      <div className="sh-hero">
        <header className="sh-hero-words">
          <h1>
            {/* Read as one line, "Shorting the ASX: Australia’s most shorted stocks …", which is
                the phrase the page is found by. */}
            <span className="sh-kicker">
              Shorting the ASX<span className="sh-visually-hidden">: </span>
            </span>
            Australia’s most shorted stocks, from official ASIC data
          </h1>
          <p className="sh-hero-lead">
            Everything you need to track shorting on the ASX: official ASIC short selling data,
            updated daily with a four trading day (T+4) delay. Follow the most shorted ASX stocks,
            short interest trends and industry heatmaps.
          </p>
          <SearchButton large />
          <div className="sh-hero-stamp">
            <AsicDataFreshness date={asicAsOf} />
            <TextLink href="/methodology">How the data works</TextLink>
          </div>
          {figures.length > 0 && <FigureStrip label="Key figures" items={figures} />}
        </header>
        <ShortList initialRows={rows} />
      </div>

      {stocks.length > rows.length && <ShortsMap stocks={stocks} asOf={reportDate} />}

      <div className="sh-reuse">
        <BreakingNewsBanner />
        <PremiumUpsellBanner />
      </div>

      {moves.rose.length > 0 && moves.fell.length > 0 && (
        <Section
          id="moves"
          title="Biggest moves this month"
          sub={
            <>
              The largest changes in short interest
              {movesFrom && asOf && ` from ${shortDate(movesFrom)} to ${reportDate}`}, among the 100
              most shorted. A rise in short interest is red, a fall is green.
            </>
          }
          action={{ href: "/top", label: "All movers" }}
        >
          <div className="sh-cols">
            <MoversCard title="Short interest rose" rows={moves.rose} />
            <MoversCard title="Short interest fell" rows={moves.fell} />
          </div>
          <div className="sh-reuse sh-reuse--prose">
            <Suspense fallback={null}>
              <ShortFlowNarrative />
            </Suspense>
          </div>
        </Section>
      )}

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
    </main>
  );
}
