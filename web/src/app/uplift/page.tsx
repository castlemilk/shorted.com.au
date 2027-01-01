import type { Metadata } from "next";
import localFont from "next/font/local";
import { Suspense } from "react";
import "~/styles/uplift/lists.css";
import "~/styles/uplift/home.css";
import "~/styles/uplift/landing.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import {
  DatasetStructuredData,
  EnhancedOrganizationSchema,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { DayTiles } from "~/@/components/uplift/home/day-tiles";
import { HomeRanking } from "~/@/components/uplift/home/home-ranking";
import { HomeQuestions } from "~/@/components/uplift/home/home-questions";
import { HomeStory } from "~/@/components/uplift/home/home-story";
import { LeadTile } from "~/@/components/uplift/home/lead-tile";
import { cx } from "~/@/components/uplift/format";
import { siteConfig } from "~/@/config/site";
import { brandImages } from "~/@/lib/seo/brand-images";
import { homeShorts } from "./_home/home-data";
import { TheLatest } from "./_home/the-latest";
import { theStory } from "./_home/the-story";

/**
 * The home page in the new look, served at "/" to a visitor with the `web-ui-uplift` flag.
 * The current one is app/page.tsx. Its structured data, questions and links are all here. The
 * ranking as a table is at /top, and the week's changes in words are on Market pulse.
 */

/** The face of this page's large words. No other page loads it. */
const wide = localFont({
  src: "../../fonts/archivo/Archivo-Latin-Wide-600.woff2",
  weight: "600",
  variable: "--font-uplift-wide",
  display: "swap",
});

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
  const { asOf, asicAsOf, lastGood, incomplete, rows, stocks, leaveOut, day, lead, facts, reported } = shorts;
  const story = theStory();
  // A retry or a saved ranking must not hold the normal day-long window (app/page.tsx).
  if (rows.length === 0 || lastGood) await bailOnEmptyRender();

  return (
    <main id="content" className={`sh-home ${wide.variable}`}>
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

      <div className="sh-at">
        <DayTiles day={day} hasLead={lead !== null} />
        {lead && <LeadTile {...lead} whole={!day || day.slots.length < 2} />}
        <HomeRanking
          initialRows={rows}
          initialStocks={stocks}
          facts={facts}
          leaveOut={leaveOut}
          reported={reported}
          asOf={asOf}
          lead={lead?.row.code}
          incomplete={incomplete}
        />
        {story && <HomeStory story={story} />}
        <Suspense fallback={<section className={cx("sh-at-tile sh-lt", !story && "is-wide")} aria-hidden />}>
          <TheLatest stocks={stocks} story={story?.href} />
        </Suspense>
        <HomeQuestions wide={!story} />
      </div>
    </main>
  );
}
