import { type Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { HomepageFaq } from "~/@/components/home/homepage-faq";
import {
  DatasetStructuredData,
  EnhancedOrganizationSchema,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { homeDataset, homeLanguages, homeLlmMeta, homeMetadata } from "~/@/lib/home/seo";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getHomeModel } from "~/app/actions/home/get-home-model";
import {
  HomeAlertsCallout,
  HomeGoDeeper,
  HomeHero,
  HomeMarketMoves,
  HomeMovers,
  HomeNewsAndReports,
  HomeRankingsTable,
  HomeReport,
  HomeTreemap,
  HomeWhatElse,
} from "./home-sections";

/*
 * The uplift home. The middleware rewrites "/" here when the uplift is on and
 * answers 404 to a request for /uplift/home itself, so to a visitor and to a
 * crawler this page IS "/": the same metadata, canonical, JSON-LD and LLM meta
 * as today's home (app/page.tsx), from the module both share.
 *
 * ISR like today's home: the day-long window, refreshed by the sync's ping (the
 * reads carry shorts-latest), the market-moves ping (market-moves:home) and the
 * page warmer, all of which name "/" and the tags this page shares with it.
 * Nothing here reads cookies, headers or searchParams.
 */
export const revalidate = 86400;

export const metadata: Metadata = {
  ...homeMetadata,
  alternates: {
    canonical: siteConfig.url,
    languages: homeLanguages,
  },
};

export default async function UpliftHomePage() {
  const { model, status } = await getHomeModel();
  // A missing, saved or stale ranking must not hold the day-long window.
  if (!status.cacheable) await bailOnEmptyRender();

  return (
    <main className="mx-auto flex w-full max-w-[1328px] flex-col gap-8 px-6 pb-16 pt-8">
      <DatasetStructuredData
        datasetInfo={{
          ...homeDataset,
          // The ASIC report date the "as at" stamp shows, as today's home
          // writes it (the report day at UTC midnight); omitted without one.
          dateModified: model.asAt ? `${model.asAt}T00:00:00.000Z` : undefined,
        }}
      />
      <EnhancedOrganizationSchema />
      <LLMMeta {...homeLlmMeta} />

      <HomeHero model={model} status={status} />
      <HomeTreemap model={model} />
      <HomeMovers model={model} />
      <HomeReport model={model} />
      <HomeMarketMoves moves={model.marketMoves} />
      <HomeNewsAndReports model={model} />
      <HomeWhatElse />
      <HomeAlertsCallout />

      {/* Today's FAQ, from the same source as its FAQPage JSON-LD, with the
          section's own container padding taken off inside this column. */}
      <div className="flex flex-col gap-0 [&>section]:mx-0 [&>section]:max-w-none [&>section]:p-0">
        <HomepageFaq />
      </div>
      <HomeRankingsTable model={model} />
      <HomeGoDeeper />
    </main>
  );
}
