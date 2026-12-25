import { siteConfig } from "~/@/config/site";
import { getTopShortsData } from "~/app/actions/getTopShorts";

/** The stocks /insider-trading lists, for both looks of the page. A server module. */

export interface InsiderHubStock {
  productCode: string;
  name: string;
}

export async function insiderHubStocks(): Promise<InsiderHubStock[]> {
  // Seed the hub with the most-shorted stocks — those are the highest-
  // traffic surfaces and most likely to have actionable insider activity.
  let stocks: InsiderHubStock[] = [];
  try {
    const response = await getTopShortsData("max", 60, 0);
    if (response) {
      stocks = response.timeSeries
        .map((ts) => ({
          productCode: ts.productCode ?? "",
          name: ts.name ?? "",
        }))
        .filter((s) => /^[A-Z0-9]{1,4}$/.test(s.productCode));
    }
  } catch {
    stocks = [];
  }
  return stocks;
}

export function insiderHubJsonLd(stocks: readonly InsiderHubStock[]) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "ASX Insider Trading & Director Trades",
    description:
      "Index of ASX-listed stocks with director trades and insider activity tracking.",
    url: `${siteConfig.url}/insider-trading`,
    isPartOf: {
      "@type": "WebSite",
      name: "Shorted",
      url: siteConfig.url,
    },
    mainEntity: {
      "@type": "ItemList",
      itemListElement: stocks.slice(0, 30).map((s, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: `${siteConfig.url}/insider-trading/${s.productCode}`,
        name: `${s.name || s.productCode} Insider Trading`,
      })),
    },
  };
}
