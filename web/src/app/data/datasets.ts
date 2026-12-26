import { siteConfig } from "~/@/config/site";
import { ASIC_REPORTS_URL } from "~/@/lib/seo/asic-source";

/** The datasets `/data` lists, and their structured data. */

interface DatasetSource {
  label: string;
  organization: string;
  url: string;
}

const ASIC_REPORTS: DatasetSource = {
  label: "ASIC daily short position reports",
  organization: "Australian Securities and Investments Commission",
  url: ASIC_REPORTS_URL,
};

interface DatasetEntry {
  slug: string;
  name: string;
  description: string;
  browseHref: string;
  rpcName: string;
  sources: DatasetSource[];
  temporalCoverage?: string;
  keywords: string[];
  variables: Array<{ name: string; unit: string; description: string }>;
}

export const DATASETS: DatasetEntry[] = [
  {
    slug: "top-shorts",
    name: "Top Shorted ASX Stocks",
    description:
      "Daily-updated rankings of the most shorted stocks on the Australian Securities Exchange, with current short interest percentage and historical time series. Sourced from official ASIC short position reports.",
    browseHref: "/top",
    rpcName: "GetTopShorts",
    sources: [ASIC_REPORTS],
    keywords: [
      "ASX top shorts",
      "short interest",
      "ASIC reports",
      "Australian stocks",
    ],
    variables: [
      { name: "productCode", unit: "ticker", description: "ASX stock code" },
      { name: "latestShortPosition", unit: "PERCENT", description: "Latest short interest percentage" },
    ],
  },
  {
    slug: "historical-short-positions",
    name: "Historical ASX Short Positions Time Series",
    description:
      "Daily time series of ASIC-reported short positions for ASX-listed securities from June 2010. Includes percentage of shares on issue held short and absolute reported short positions.",
    browseHref: "/shorts/BHP",
    rpcName: "GetStockData",
    sources: [ASIC_REPORTS],
    temporalCoverage: "2010-06/..",
    keywords: [
      "historical short interest",
      "ASX time series",
      "short selling history",
    ],
    variables: [
      { name: "points[].timestamp", unit: "ISO-8601", description: "Observation date" },
      { name: "points[].shortPosition", unit: "PERCENT", description: "Short interest percentage on that date" },
      { name: "points[].reportedShortPositions", unit: "shares", description: "Reported shares held short on that date" },
    ],
  },
  {
    slug: "industry-treemap",
    name: "ASX Short Positions by Industry",
    description:
      "Short positions and short-interest changes for ASX-listed securities, grouped by industry for the selected period.",
    browseHref: "/industry",
    rpcName: "GetIndustryTreeMap",
    sources: [ASIC_REPORTS],
    keywords: [
      "ASX sector data",
      "industry short interest",
      "treemap",
      "sector rotation",
    ],
    variables: [
      { name: "stocks[].industry", unit: "name", description: "Industry group" },
      { name: "stocks[].productCode", unit: "ticker", description: "ASX stock code" },
      { name: "stocks[].shortPosition", unit: "PERCENT", description: "Short interest or percentage change, depending on the selected view" },
    ],
  },
  {
    slug: "stock-prices",
    name: "ASX Historical Stock Prices",
    description:
      "Daily OHLCV (open, high, low, close, volume) historical stock prices for ASX-listed securities, used alongside short position data for correlation and event-study analysis.",
    browseHref: "/shorts/BHP",
    rpcName: "GetHistoricalPrices",
    sources: [
      {
        label: "Yahoo Finance historical prices",
        organization: "Yahoo Finance",
        url: "https://finance.yahoo.com/",
      },
      {
        label: "Alpha Vantage (fallback)",
        organization: "Alpha Vantage",
        url: "https://www.alphavantage.co/",
      },
    ],
    keywords: [
      "ASX stock prices",
      "OHLCV",
      "historical prices",
      "Australian equities",
    ],
    variables: [
      { name: "date", unit: "ISO-8601", description: "Trading date" },
      { name: "open", unit: "AUD", description: "Opening price" },
      { name: "close", unit: "AUD", description: "Closing price" },
      { name: "adjustedClose", unit: "AUD", description: "Dividend & split adjusted close" },
      { name: "volume", unit: "shares", description: "Trading volume" },
    ],
  },
  {
    slug: "director-trades",
    name: "ASX Director Trades & Insider Activity",
    description:
      "Director interest changes from ASX Appendix 3Y filings, with fields for stock code, trade type, share count and disclosed value.",
    browseHref: "/insider-trading",
    rpcName: "GetDirectorTrades",
    sources: [
      {
        label: "Company Appendix 3Y filings published by ASX",
        organization: "Australian Securities Exchange",
        url: "https://www.asx.com.au/markets/trade-our-cash-market/todays-announcements",
      },
    ],
    keywords: [
      "insider trading",
      "director trades",
      "ASX Appendix 3Y",
    ],
    variables: [
      { name: "directorName", unit: "string", description: "Trading director" },
      { name: "tradeType", unit: "enum", description: "buy / sell / exercise_options" },
      { name: "sharesTraded", unit: "shares", description: "Volume of the trade" },
      { name: "totalValue", unit: "AUD", description: "Disclosed total value" },
      { name: "tradeDate", unit: "ISO-8601", description: "Trade date" },
    ],
  },
];

export function datasetCitation(d: DatasetEntry) {
  const sources = d.sources.map((source) => source.label).join(" and ");
  return `Shorted.com.au. ${d.name}. Derived from ${sources}. ${siteConfig.url}/data#${d.slug}`;
}

function sourceOrganization(source: DatasetSource) {
  return {
    "@type": "Organization",
    name: source.organization,
    url: source.url,
  };
}

export function buildDatasetSchema(d: DatasetEntry) {
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: d.name,
    description: d.description,
    identifier: `https://shorted.com.au/data#${d.slug}`,
    url: `${siteConfig.url}/data#${d.slug}`,
    keywords: d.keywords,
    creator: {
      "@type": "Organization",
      name: siteConfig.name,
      url: siteConfig.url,
    },
    publisher: {
      "@type": "Organization",
      name: siteConfig.name,
      url: siteConfig.url,
      logo: {
        "@type": "ImageObject",
        url: siteConfig.logo.url,
        width: siteConfig.logo.width,
        height: siteConfig.logo.height,
      },
    },
    sourceOrganization: d.sources.map(sourceOrganization),
    inLanguage: "en-AU",
    spatialCoverage: {
      "@type": "Place",
      name: "Australia",
      address: { "@type": "PostalAddress", addressCountry: "AU" },
    },
    ...(d.temporalCoverage ? { temporalCoverage: d.temporalCoverage } : {}),
    citation: datasetCitation(d),
    variableMeasured: d.variables.map((v) => ({
      "@type": "PropertyValue",
      name: v.name,
      unitText: v.unit,
      description: v.description,
    })),
  };
}

export function buildDataHubSchema(dataAsOf: Date | undefined | null) {
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "ASX Short Position Data",
    description: "ASIC-reported ASX short positions compiled by Shorted, with historical coverage from June 2010.",
    url: `${siteConfig.url}/data`,
    publisher: { "@type": "Organization", name: siteConfig.name, url: siteConfig.url },
    sourceOrganization: sourceOrganization(ASIC_REPORTS),
    temporalCoverage: "2010-06/..",
    ...(dataAsOf ? { dateModified: dataAsOf.toISOString() } : {}),
  };
}
