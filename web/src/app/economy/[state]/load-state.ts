import { getEconomicSeries } from "~/app/actions/getEconomy";
import { bailOnEmptyRender } from "~/app/actions/config";
import type { GetEconomicSeriesResponse } from "~/gen/shorts/v1alpha1/economy_pb";
import type { EconomyIconName } from "@/components/economy/economy-icon";
import { hasLabour } from "@/components/economy/availability";
import { stateEconomyIndicators } from "./state-metadata";
import {
  ECONOMY_SERIES_FORMATTERS,
  STATE_NAMES,
  STATE_SLUGS,
  type StateSlug,
} from "@/lib/economy/map-metrics";
import {
  ECONOMY_TOPICS,
  PUBLISHED_ECONOMY_TOPIC_PAIRS,
  economyTopicCopyForState,
  economyTopicHeadlineKey,
  type EconomyTopicDefinition,
} from "@/lib/economy/topics";

/** What `/economy/[state]` reads on the server, for the current page and the uplift's. */

// The chips and the topic readings use only the newest observation of each
// series. Uncapped, the three chip keys alone return 566 observations (32 KB
// for Victoria), and the ten keys with the topic headlines 67 KB (measured
// 2026-10-21).
const LATEST_ONLY = 1;

export function isStateSlug(s: string): s is StateSlug {
  return (STATE_SLUGS as readonly string[]).includes(s);
}

function latest(
  response: GetEconomicSeriesResponse | undefined,
  key: string,
): number | undefined {
  const s = response?.series.find((d) => d.info?.seriesKey === key);
  const obs = s?.observations;
  return obs?.length ? obs[obs.length - 1]!.value : undefined;
}

/**
 * A period as its frequency reads it: "Aug 2026" for a month, "Apr–Jun 2026"
 * for a quarter (stored as the quarter's first day), "2025" for a year. A
 * month-only label named a quarter by its first month, so the June quarter's
 * state final demand read "Apr 2026".
 */
function periodLabel(seconds: bigint | undefined, frequency: string): string {
  if (!seconds) return "";
  const start = new Date(Number(seconds) * 1000);
  if (Number.isNaN(start.getTime())) return "";
  const year = start.getUTCFullYear();
  if (frequency === "annual") return String(year);
  const month = (date: Date) =>
    date.toLocaleDateString("en-AU", { month: "short", timeZone: "UTC" });
  if (frequency === "quarterly" && start.getUTCMonth() % 3 === 0) {
    const end = new Date(Date.UTC(year, start.getUTCMonth() + 2, 1));
    return `${month(start)}–${month(end)} ${year}`;
  }
  return `${month(start)} ${year}`;
}

function latestPeriod(
  response: GetEconomicSeriesResponse | undefined,
  key: string,
): string {
  const s = response?.series.find((d) => d.info?.seriesKey === key);
  return periodLabel(
    s?.observations.at(-1)?.period?.seconds,
    s?.info?.frequency ?? "",
  );
}

/** "The unemployment rate was 5.2% in Aug 2026 (seasonally adjusted)." */
function topicReading(
  response: GetEconomicSeriesResponse | undefined,
  definition: EconomyTopicDefinition,
  state: StateSlug,
): string | undefined {
  const key = economyTopicHeadlineKey(definition, state);
  const value = latest(response, key);
  const period = latestPeriod(response, key);
  if (value === undefined || !Number.isFinite(value) || !period) {
    return undefined;
  }
  const { format, sentenceTemplate } = definition.headline;
  return sentenceTemplate
    .replace("{value}", ECONOMY_SERIES_FORMATTERS[format](value))
    .replace("{period}", period);
}

function fmtAud(v: number): string {
  const a = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(0)}M`;
  return `${sign}$${a.toFixed(0)}`;
}

export interface StateChip {
  icon: EconomyIconName;
  label: string;
  value: string;
  sub: string;
}

export async function loadStateEconomy(state: StateSlug) {
  const name = STATE_NAMES[state];

  // ONE server RPC feeds the SSR chip strip and the topic readings.
  // Unemployment is only published (seasonally adjusted) where HAS_LABOUR —
  // the strip is undefined-tolerant, so a missing key just drops its chip
  // (same posture as the hub), and a missing topic reading falls back to the
  // topic's description.
  const unemploymentKey = `labour.unemployment_rate.total.${state}.seasadj`;
  const sfdKey = `gdp.state_final_demand_chain_volume.total.${state}.seasadj`;
  const exportsKey = `trade.export_value.total.${state}`;
  const chipKeys = [
    ...(hasLabour(state) ? [unemploymentKey] : []),
    sfdKey,
    exportsKey,
  ];
  const topics = PUBLISHED_ECONOMY_TOPIC_PAIRS.filter(
    (pair) => pair.state === state,
  ).map(({ topic }) => ECONOMY_TOPICS[topic]);
  const headlineKeys = [
    ...new Set([
      ...chipKeys,
      ...topics.map((definition) => economyTopicHeadlineKey(definition, state)),
    ]),
  ];
  const headline = await getEconomicSeries(headlineKeys, LATEST_ONLY).catch(
    () => undefined,
  );
  // A failed or cold read must not bake a page without its readings into the
  // route cache for the whole revalidate window.
  if (!headline?.series.length) await bailOnEmptyRender();

  const unemployment = hasLabour(state)
    ? latest(headline, unemploymentKey)
    : undefined;
  const sfd = latest(headline, sfdKey);
  const exportsAud = latest(headline, exportsKey);
  const chips: (StateChip | false)[] = [
    unemployment !== undefined && {
      icon: "unemployment",
      label: "Unemployment",
      value: `${unemployment.toFixed(1)}%`,
      sub: `ABS, seas. adj. · ${latestPeriod(headline, unemploymentKey)}`,
    },
    sfd !== undefined && {
      icon: "sfd",
      label: "State final demand",
      value: fmtAud(sfd),
      sub: `ABS, chain volume · ${latestPeriod(headline, sfdKey)}`,
    },
    exportsAud !== undefined && {
      icon: "exports",
      label: "Goods exports",
      value: fmtAud(exportsAud),
      sub: `ABS · ${latestPeriod(headline, exportsKey)}`,
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `${name} economic snapshot`,
    description: `${name}: ${stateEconomyIndicators(state).join(", ")}.`,
    creator: {
      "@type": "Organization",
      name: "Shorted",
      url: "https://shorted.com.au",
    },
    isAccessibleForFree: true,
    license: "https://creativecommons.org/licenses/by/4.0/",
    spatialCoverage: name,
    sourceOrganization: [
      {
        "@type": "GovernmentOrganization",
        name: "Australian Bureau of Statistics",
        url: "https://abs.gov.au",
      },
      {
        "@type": "GovernmentOrganization",
        name: "Department of Climate Change, Energy, the Environment and Water",
        url: "https://www.energy.gov.au",
      },
    ],
  };

  return {
    name,
    url: `https://shorted.com.au/economy/${state}`,
    chips: chips.filter((chip): chip is StateChip => chip !== false),
    topics: topics.map((definition) => {
      const copy = economyTopicCopyForState(definition, state);
      return {
        slug: definition.slug,
        title: copy.h1,
        // Without a reading, the topic page's own summary stands in.
        reading: topicReading(headline, definition, state) ?? copy.description,
      };
    }),
    jsonLd,
  };
}
