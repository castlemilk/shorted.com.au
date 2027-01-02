import { type Stock } from "~/gen/stocks/v1alpha1/stocks_pb";
import { siteConfig } from "~/@/config/site";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { evaluatePairComparisonCaveats } from "~/@/lib/shorts/corporate-actions";
import { canonicalSlug } from "./pair-code";

export const fmtInt = (n: number) =>
  n > 0 ? new Intl.NumberFormat("en-AU").format(Math.round(n)) : "—";
export const fmtCap = (n: number | undefined) => {
  if (!n || n <= 0) return "—";
  if (n >= 1e9) return `A$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `A$${(n / 1e6).toFixed(0)}M`;
  return `A$${Math.round(n).toLocaleString("en-AU")}`;
};

/** What both looks of a pair's page say about it. `lo` and `hi` are in the canonical order. */
export function pairView(lo: string, hi: string, stockA: Stock, stockB: Stock) {
  const canonical = canonicalSlug(lo, hi);
  const pctA = stockA.percentageShorted ?? 0;
  const pctB = stockB.percentageShorted ?? 0;
  const posA = stockA.reportedShortPositions ?? 0;
  const posB = stockB.reportedShortPositions ?? 0;
  const nameA = stockA.name || lo;
  const nameB = stockB.name || hi;
  const industryA = industryLabel(stockA.industry);
  const industryB = industryLabel(stockB.industry);

  const rawDates = [stockA.lastReportedDate, stockB.lastReportedDate]
    .filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d))
    .map((d) => d.slice(0, 10))
    .sort();
  const asOfIso = rawDates.length > 0 ? rawDates[rawDates.length - 1] : undefined;
  const asOfDisplay = asOfIso
    ? new Date(`${asOfIso}T00:00:00Z`).toLocaleDateString("en-AU", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;
  const sameIndustry = Boolean(industryA && industryB && industryA === industryB);

  const moreShorted =
    pctA > pctB ? lo : pctB > pctA ? hi : null;
  const diffPct = Math.abs(pctA - pctB);
  const pairCaveats = evaluatePairComparisonCaveats({
    codeA: lo,
    dateA: stockA.lastReportedDate,
    codeB: hi,
    dateB: stockB.lastReportedDate,
  });

  const breadcrumbItems = [
    { label: "Compare", href: "/compare" },
    { label: `${lo} vs ${hi}`, href: `/compare/${canonical}` },
  ];

  const webPageSchema = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${lo} vs ${hi} — ASX Short Interest Comparison`,
    url: `${siteConfig.url}/compare/${canonical}`,
    description: `Side-by-side ASIC short interest comparison between ${nameA} (ASX:${lo}) and ${nameB} (ASX:${hi}).`,
    ...(asOfIso ? { dateModified: asOfIso } : {}),
    inLanguage: "en-AU",
    isAccessibleForFree: true,
    keywords: [
      `${lo} vs ${hi}`,
      `${lo} short interest`,
      `${hi} short interest`,
      "ASX comparison",
    ],
    sourceOrganization: {
      "@type": "GovernmentOrganization",
      name: "Australian Securities and Investments Commission",
      alternateName: "ASIC",
      url: "https://asic.gov.au/regulatory-resources/markets/short-selling/",
    },
    isPartOf: {
      "@type": "WebSite",
      name: siteConfig.name,
      url: siteConfig.url,
    },
    about: [
      {
        "@type": "Corporation",
        name: nameA,
        tickerSymbol: lo,
        url: `${siteConfig.url}/shorts/${lo}`,
      },
      {
        "@type": "Corporation",
        name: nameB,
        tickerSymbol: hi,
        url: `${siteConfig.url}/shorts/${hi}`,
      },
    ],
    mainEntity: {
      "@type": "ItemList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          item: {
            "@type": "Corporation",
            name: nameA,
            tickerSymbol: lo,
            url: `${siteConfig.url}/shorts/${lo}`,
          },
        },
        {
          "@type": "ListItem",
          position: 2,
          item: {
            "@type": "Corporation",
            name: nameB,
            tickerSymbol: hi,
            url: `${siteConfig.url}/shorts/${hi}`,
          },
        },
      ],
    },
  };

  return {
    pctA,
    pctB,
    posA,
    posB,
    nameA,
    nameB,
    industryA,
    industryB,
    asOfIso,
    asOfDisplay,
    sameIndustry,
    moreShorted,
    diffPct,
    pairCaveats,
    breadcrumbItems,
    webPageSchema,
  };
}
