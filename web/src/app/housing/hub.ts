import type { GetHousingOverviewResponse } from "~/gen/shorts/v1alpha1/housing_pb";
import type { StateStat } from "@/lib/housing/map-lod";
import { GCCSA_TO_STATE } from "@/lib/housing/states";

/** What /housing reads from the overview, for both looks of the page. */

export const URL = "https://shorted.com.au/housing";
export const TITLE = "Australian House Prices Tracker";
export const DESCRIPTION =
  "Live Australian house-price, affordability, mortgage-rate, housing-credit and household balance-sheet data sourced from the ABS and RBA.";

export function fmtAUD(v: number): string {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${Math.round(v / 1000)}k`;
  return `$${Math.round(v)}`;
}

export function yoyDelta(pct: number): { delta: string; tone: "up" | "down" } {
  return { delta: `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}% yr`, tone: pct >= 0 ? "up" : "down" };
}

export function quarterLabel(seconds?: bigint): string {
  if (!seconds) return "";
  const d = new Date(Number(seconds) * 1000);
  return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
}

export function housingHub(overview: GetHousingOverviewResponse | undefined) {
  const metrics = overview?.metrics ?? [];
  const national = metrics.find((m) => m.regionCode === "AUS" && m.measure === "mean_price");
  const dti = metrics.find((m) => m.regionCode === "AUS" && m.measure === "debt_to_income");
  const index = metrics.find(
    (m) => m.regionCode === "AUS" && m.measure === "price_index_derived",
  );
  const capitals = metrics
    .filter((m) => m.regionType === "gccsa" && m.measure === "median_price" && m.dwellingType === "established_house")
    .sort((a, b) => b.value - a.value);

  const asOf = quarterLabel(overview?.asOf?.seconds);

  // Map GCCSA medians + change onto their state for the national choropleth hover.
  const stateStats = new Map<string, StateStat>();
  for (const m of capitals) {
    const st = GCCSA_TO_STATE[m.regionCode];
    if (st) stateStats.set(st, { median: m.value, yoyPct: m.yoyPct, qoqPct: m.qoqPct, capital: m.regionName });
  }

  return { national, dti, index, capitals, asOf, stateStats };
}

export const HOUSING_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Dataset",
  name: "Australian House Prices",
  description: DESCRIPTION,
  creator: { "@type": "Organization", name: "Shorted", url: "https://shorted.com.au" },
  isAccessibleForFree: true,
  license: "https://creativecommons.org/licenses/by/4.0/",
  spatialCoverage: "Australia",
  temporalCoverage: "1977/..",
  sourceOrganization: [
    { "@type": "GovernmentOrganization", name: "Australian Bureau of Statistics", url: "https://abs.gov.au" },
    { "@type": "Organization", name: "Reserve Bank of Australia", url: "https://rba.gov.au" },
  ],
};
