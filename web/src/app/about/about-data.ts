import { siteConfig } from "~/@/config/site";
import { getStatisticsWithCache, type AboutPageStatistics } from "~/lib/statistics";
import { getTopPageData } from "../actions/top/getTopPageData";
import { selectRankingsPreview } from "./short-rankings-preview";

/** What `/about` reads and describes, for both looks of the page. */

export const aboutPageSchema = (name: string, description: string) => ({
  "@context": "https://schema.org",
  "@type": "AboutPage",
  name,
  description,
  url: `${siteConfig.url}/about`,
  inLanguage: "en-AU",
  about: { "@type": "Organization", name: siteConfig.name, url: siteConfig.url },
  mainEntity: {
    "@type": "Person",
    name: siteConfig.founder.name,
    jobTitle: siteConfig.founder.jobTitle,
    url: `${siteConfig.url}${siteConfig.founder.profilePath}`,
    image: siteConfig.founder.image,
    worksFor: { "@type": "Organization", name: siteConfig.name, url: siteConfig.url },
    sameAs: [
      siteConfig.founder.website,
      siteConfig.founder.linkedin,
      siteConfig.founder.twitter,
      siteConfig.founder.github,
    ],
  },
});

// Fallback statistics for when API is unavailable (preview mode, offline, etc.)
const FALLBACK_STATISTICS: AboutPageStatistics = {
  companyCount: 500,
  industryCount: 25,
  latestUpdateDate: null,
};

// Timeout for the statistics fetch (4 seconds to leave margin for Vercel's 10s limit)
const STATISTICS_TIMEOUT_MS = 4000;

/**
 * Fetch statistics with a timeout to ensure the page renders quickly
 */
export async function getStatisticsWithTimeout(): Promise<AboutPageStatistics> {
  return new Promise((resolve) => {
    // Set a timeout to return fallback stats
    const timeoutId = setTimeout(() => {
      console.warn("Statistics fetch timed out, using fallback");
      resolve(FALLBACK_STATISTICS);
    }, STATISTICS_TIMEOUT_MS);

    // Try to fetch real stats
    getStatisticsWithCache()
      .then(({ data }) => {
        clearTimeout(timeoutId);
        // Validate the data - use fallback if we got zeros
        if (data.companyCount > 0) {
          resolve(data);
        } else {
          resolve(FALLBACK_STATISTICS);
        }
      })
      .catch((error) => {
        clearTimeout(timeoutId);
        console.error("Failed to fetch statistics for about page:", error);
        resolve(FALLBACK_STATISTICS);
      });
  });
}

export async function getRankingsPreview() {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getTopPageData().then(({ timeSeries }) => selectRankingsPreview(timeSeries)),
      new Promise<null>((resolve) => {
        timeout = setTimeout(() => resolve(null), STATISTICS_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
