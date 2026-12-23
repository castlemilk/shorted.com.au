import { notFound } from "next/navigation";

import { siteConfig } from "~/@/config/site";
import {
  ECONOMY_SERIES_FORMATTERS,
  STATE_NAMES,
  type EconomySeriesDisplayFormat,
  type StateSlug,
} from "~/@/lib/economy/map-metrics";
import {
  economyTopicCopyForState,
  getEconomyTopic,
  isPublishedEconomyTopic,
  type EconomyTopicDefinition,
} from "~/@/lib/economy/topics";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { bailOnEmptyRender } from "~/app/actions/config";
import { listStateCompanies } from "~/app/actions/getEconomy";
import {
  getEconomyTopicSnapshot,
  type EconomyTopicSeriesSnapshot,
} from "~/app/actions/getEconomyTopic";
import { isStateSlug } from "../load-state";

/** What `/economy/[state]/[topic]` reads and how it names it, for the current page and the uplift's. */

export function resolveRoute(stateValue: string, topicValue: string) {
  const definition = getEconomyTopic(topicValue);
  if (
    !isStateSlug(stateValue) ||
    !definition ||
    !isPublishedEconomyTopic(stateValue, definition.slug)
  ) {
    notFound();
  }
  return { state: stateValue, definition };
}

const METRIC_LABELS: Record<string, string> = {
  balance: "Trade balance",
  dwelling_units: "Dwelling units approved",
  dwelling_units_per_100k: "Dwelling units approved per 100,000 people",
  employed_persons: "Employed people",
  erp: "Estimated resident population",
  household: "Household spending",
  household_per_capita: "Household spending per capita",
  household_yoy: "Household spending growth, year-on-year",
  job_vacancies: "Job vacancies",
  natural_increase: "Natural increase",
  net_interstate_migration: "Net interstate migration",
  net_overseas_migration: "Net overseas migration",
  new_commitments: "New lending commitments",
  participation_rate: "Participation rate",
  real_wpi_yoy: "Real wage growth, year-on-year",
  sales: "Business sales",
  state_final_demand_chain_volume: "State final demand, chain volume",
  state_final_demand_per_capita: "State final demand per capita",
  unemployment_rate: "Unemployment rate",
  wage_price_index: "Wage price index",
  wages: "Business wages and salaries",
  work_done: "Construction work done",
  wpi: "Wage price index",
  wpi_yoy: "Wage growth, year-on-year",
};

function humanize(value: string): string {
  const spaced = value.replace(/[-_]+/g, " ").trim();
  return spaced ? `${spaced[0]!.toUpperCase()}${spaced.slice(1)}` : "Series";
}

export function seriesName(series: EconomyTopicSeriesSnapshot): string {
  const metric = METRIC_LABELS[series.metric] ?? humanize(series.metric);
  if (!series.product || series.product === "total") return metric;
  return `${metric} — ${humanize(series.product)}`;
}

export function formatForUnit(unit: string): EconomySeriesDisplayFormat {
  const normalized = unit.trim().toLowerCase();
  if (normalized.includes("percent") || normalized === "%") return "percent";
  if (normalized.includes("aud") || normalized.includes("dollar")) return "aud";
  if (normalized.includes("index")) return "index";
  if (normalized.includes("megalitre")) return "megalitres";
  if (normalized.includes("rate") || normalized.includes("per_100")) return "rate";
  return "number";
}

export function formatChange(
  value: number,
  format: EconomySeriesDisplayFormat,
): string {
  const formatted = ECONOMY_SERIES_FORMATTERS[format](value);
  return value > 0 ? `+${formatted}` : formatted;
}

export function displayMetadata(value: string, fallback = "Not specified"): string {
  return value.trim() ? humanize(value) : fallback;
}

export function adjustmentLabel(adjustment: string): string {
  if (adjustment === "seasadj") return "Seasonally adjusted";
  if (adjustment === "original") return "Original";
  if (adjustment === "trend") return "Trend";
  return displayMetadata(adjustment);
}

export function formatPeriod(period: string): string {
  const date = new Date(`${period}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return period;
  return date.toLocaleDateString("en-AU", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export interface EditorialCompany {
  stockCode: string;
  companyName: string;
  industry: string;
  weight: number;
  basis: string;
  source: string;
}

export function exposureBand(weight: number): string {
  if (weight >= 0.5) return "Majority of operations (estimate)";
  if (weight >= 0.25) return "Significant operations exposure (estimate)";
  return "Some operations exposure (estimate)";
}

export async function loadEconomyTopic(state: StateSlug, definition: EconomyTopicDefinition) {
  const stateName = STATE_NAMES[state];
  const copy = economyTopicCopyForState(definition, state);
  const url = `${siteConfig.url}/economy/${state}/${definition.slug}`;

  const [snapshot, companyResponse] = await Promise.all([
    getEconomyTopicSnapshot(state, definition.slug),
    listStateCompanies(state, 8).catch(() => undefined),
  ]);
  const series = snapshot?.series ?? [];
  if (series.length === 0) await bailOnEmptyRender();

  // Apply the stock-page editorial rule: expose only evidence-backed LLM
  // operating estimates. Headquarters fallbacks and basis-less rows would
  // imply a precision the underlying company research does not support.
  const companies = (companyResponse?.companies ?? [])
    .filter(
      (company) =>
        company.source === "llm" &&
        Number.isFinite(company.weight) &&
        company.weight > 0 &&
        company.basis.trim().length > 0,
    )
    .map((company) => ({
      stockCode: company.stockCode,
      companyName: company.companyName,
      industry: industryLabel(company.industry),
      weight: company.weight,
      basis: company.basis,
      source: company.source,
    }));

  const sources = [...new Set(series.map((item) => item.sourceKey).filter(Boolean))];
  const licences = [
    ...new Set(series.map((item) => item.sourceLicence).filter(Boolean)),
  ];
  const frequencies = [
    ...new Set(series.map((item) => item.frequency).filter(Boolean)),
  ];
  const breadcrumbItems = [
    { label: "Economy", href: "/economy" },
    { label: stateName, href: `/economy/${state}` },
    { label: definition.name, href: `/economy/${state}/${definition.slug}` },
  ];
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: copy.h1,
    description: copy.description,
    url,
    isAccessibleForFree: true,
    creator: {
      "@type": "Organization",
      name: siteConfig.name,
      url: siteConfig.url,
    },
    spatialCoverage: stateName,
    license:
      licences.length === 1
        ? licences[0]
        : licences.length > 1
          ? licences
          : undefined,
    sourceOrganization: sources.map((source) => ({
      "@type": "Organization",
      name: source,
    })),
    variableMeasured: series.map((item) => ({
      "@type": "PropertyValue",
      name: seriesName(item),
      unitText: item.unit,
      measurementTechnique: `${item.frequency}; ${adjustmentLabel(item.adjustment)}`,
    })),
  };

  return {
    stateName,
    copy,
    url,
    series,
    companies,
    sources,
    frequencies,
    breadcrumbItems,
    jsonLd,
  };
}
