/// <reference types="jest" />
import { describe, expect, it, jest } from "@jest/globals";

/**
 * The uplift home answers at "/" (the middleware rewrites to it), so its
 * document head must be today's home's: the same title, description,
 * canonical, Open Graph and Twitter, no robots key (an indexable page sets
 * none: robots-undefined.test.ts), and the same ISR window.
 */

// Today's home pulls Connect, protobuf and a dozen data sections; none is
// under test here (home-dataset-date.test.tsx renders it).
jest.mock("@connectrpc/connect", () => ({ createClient: jest.fn(() => ({})) }));
jest.mock("@connectrpc/connect-web", () => ({ createConnectTransport: jest.fn(() => ({})) }));
jest.mock("next/dynamic", () => () => () => null);
jest.mock("~/app/actions/getTopShorts", () => ({ getTopShortsData: jest.fn() }));
jest.mock("~/app/actions/getIndustryTreeMap", () => ({ getIndustryTreeMap: jest.fn() }));
jest.mock("~/app/actions/reports/getReportData", () => ({
  getEnhancedWeeklyReportData: jest.fn(),
  getAvailableWeekSlugs: jest.fn(),
}));
jest.mock("~/app/home-content", () => ({ HomeContent: () => null }));
jest.mock("~/app/actions/config", () => ({ bailOnEmptyRender: jest.fn() }));
jest.mock("~/app/actions/homeRankings", () => ({ homeRankings: jest.fn() }));
jest.mock("~/app/top-shorts-fallback", () => ({ TopShortsFallback: () => null }));
jest.mock("~/app/browse-by-industry", () => ({ BrowseByIndustry: () => null }));
jest.mock("~/app/trending-this-week", () => ({ TrendingThisWeek: () => null }));
jest.mock("~/app/short-flow-narrative", () => ({ ShortFlowNarrative: () => null }));
jest.mock("~/app/latest-from-blog", () => ({ LatestFromBlog: () => null }));
jest.mock("~/app/latest-market-news", () => ({ LatestMarketNews: () => null }));
jest.mock("~/app/latest-market-moves", () => ({ LatestMarketMoves: () => null }));
jest.mock("~/@/components/ui/breaking-news-banner-loader", () => ({ BreakingNewsBanner: () => null }));
jest.mock("~/@/components/premium/premium-upsell-banner", () => ({ PremiumUpsellBanner: () => null }));
jest.mock("~/@/components/home/homepage-faq", () => ({ HomepageFaq: () => null }));
jest.mock("~/@/components/news/masthead/featured-story", () => ({ FeaturedStory: () => null }));
jest.mock("~/@/components/news/masthead/featured", () => ({ FEATURED: [] }));
// The uplift home's model and sections.
jest.mock("~/app/actions/home/get-home-model", () => ({ getHomeModel: jest.fn() }));
jest.mock("../home-sections", () => ({}));

import * as classic from "~/app/page";
import * as uplift from "../page";

describe("the uplift home's document head", () => {
  it("is today's home's metadata, key for key", () => {
    expect(uplift.metadata).toEqual(classic.metadata);
  });

  it("names the site root as its canonical and sets no robots key", () => {
    const { metadata } = uplift;
    expect(metadata.title).toEqual({ absolute: expect.any(String) });
    expect(metadata.description).toEqual(classic.metadata.description);
    expect(metadata.alternates?.canonical).toBe("https://shorted.com.au");
    expect("robots" in metadata).toBe(false);
  });

  it("keeps today's ISR window", () => {
    expect(uplift.revalidate).toBe(classic.revalidate);
    expect(uplift.revalidate).toBe(86400);
  });
});
