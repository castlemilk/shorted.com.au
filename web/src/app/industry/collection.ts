import type { IndustryStats } from "~/app/actions/industry/getIndustryData";

/**
 * CollectionPage + ItemList: exposes every industry/sector as a
 * structured child so crawlers can ingest the sector taxonomy.
 */
export function industryCollection(industryData: readonly IndustryStats[]) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "ASX Short Positions by Industry",
    description:
      "Short selling activity across ASX industry sectors. Aggregated short interest, ranked stock lists, and sector trends from official ASIC data.",
    url: "https://shorted.com.au/industry",
    isPartOf: {
      "@type": "WebSite",
      name: "Shorted",
      url: "https://shorted.com.au",
    },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: industryData.length,
      itemListElement: industryData.map((industry, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: `https://shorted.com.au/industry/${industry.slug}`,
        name: `${industry.name} - ASX Short Positions`,
      })),
    },
  };
}
