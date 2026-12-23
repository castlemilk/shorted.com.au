import { type Metadata } from "next";
import AboutClient from "./about-client";
import { aboutPageSchema, getRankingsPreview, getStatisticsWithTimeout } from "./about-data";
import { ShortRankingsPreview } from "./short-rankings-preview";
import { CompanySection } from "./company-section";
import { siteConfig } from "~/@/config/site";
import { EnhancedOrganizationSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";

const TITLE = "About Shorted — Company, Founder & ASX Short Data Platform";
const DESCRIPTION =
  "Shorted.com.au is an independent Melbourne-built fintech platform, founded by Ben Ebsworth, that turns ASIC short position data into charts, alerts and an API. Free to use, with Premium and API plans.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "about Shorted",
    "Shorted.com.au founder",
    "Ben Ebsworth",
    "ASX short selling data",
    "ASIC short positions",
    "Australian fintech startup",
    "short interest tracker",
    "ASX short data API",
  ],
  authors: [{ name: siteConfig.founder.name, url: siteConfig.founder.website }],
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: `${siteConfig.url}/about`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
  },
  alternates: {
    canonical: `${siteConfig.url}/about`,
  },
};

// Allow page to be cached but revalidated periodically
// This ensures the static shell is cached, while the data is fetched fresh periodically
export const revalidate = 86400;

export default async function Page() {
  const [statistics, rankings] = await Promise.all([
    getStatisticsWithTimeout(),
    getRankingsPreview(),
  ]);

  return (
    <>
      <EnhancedOrganizationSchema />
      <JsonLd data={aboutPageSchema(TITLE, DESCRIPTION)} />
      <AboutClient
        initialStatistics={statistics}
        companySection={<CompanySection />}
        rankingsPreview={<ShortRankingsPreview snapshot={rankings} />}
      />
    </>
  );
}
