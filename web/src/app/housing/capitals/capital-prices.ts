import { notFound } from "next/navigation";

import { siteConfig } from "~/@/config/site";
import { CAPITALS, getCapital } from "~/@/lib/housing/capitals";
import { STATE_NAMES, stateSlug } from "~/@/lib/housing/states";
import { HOUSING_RANKINGS } from "~/@/lib/housing-rankings/registry";
import { bailOnEmptyRender } from "~/app/actions/config";
import {
  getCapitalPrices,
  type CapitalPricePointSnapshot,
  type CapitalPriceSeriesSnapshot,
} from "~/app/actions/getCapitalPrices";

/** What the capital-city pages read and work out, for both looks of each. */

export const canonical = `${siteConfig.url}/housing/capitals`;
export const description =
  "Compare median house prices by Australian capital city, ranked from official quarterly ABS established-house transfers with house-versus-unit spreads.";

function latestPoint(series: CapitalPriceSeriesSnapshot | null) {
  return series?.points.at(-1) ?? null;
}

export function changePercent(
  current: CapitalPricePointSnapshot | null,
  previous: CapitalPricePointSnapshot | undefined,
): number | null {
  if (!current || !previous || previous.value === 0) return null;
  return ((current.value - previous.value) / previous.value) * 100;
}

export function yearAgoPoint(
  points: readonly CapitalPricePointSnapshot[],
  latest: CapitalPricePointSnapshot | null,
) {
  if (!latest) return undefined;
  const latestDate = new Date(`${latest.period}T00:00:00.000Z`);
  if (Number.isNaN(latestDate.getTime())) return undefined;

  return [...points].reverse().find((point) => {
    const date = new Date(`${point.period}T00:00:00.000Z`);
    return (
      date.getUTCFullYear() === latestDate.getUTCFullYear() - 1 &&
      date.getUTCMonth() === latestDate.getUTCMonth()
    );
  });
}

export function formatPeriod(period: string): string {
  const date = new Date(`${period}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return period;
  return date.toLocaleDateString("en-AU", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Every capital, dearest first. */
export async function loadCapitals() {
  const snapshots = await Promise.all(
    CAPITALS.map(async (capital) => ({
      capital,
      snapshot: await getCapitalPrices(
        capital.regionCode,
        capital.restOfStateCode,
      ),
    })),
  );

  const ranked = snapshots
    .map(({ capital, snapshot }) => ({
      capital,
      house: latestPoint(snapshot?.house ?? null),
      unit: latestPoint(snapshot?.unit ?? null),
    }))
    .sort((a, b) => (b.house?.value ?? -1) - (a.house?.value ?? -1));
  const hasHousePrices = ranked.some(({ house }) => house !== null);
  if (!hasHousePrices) await bailOnEmptyRender();

  const itemListSchema = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Australian capital city median house prices",
    description,
    numberOfItems: ranked.filter(({ house }) => house !== null).length,
    itemListElement: ranked.flatMap(({ capital, house }, index) =>
      house
        ? [
            {
              "@type": "ListItem",
              position: index + 1,
              name: capital.name,
              url: `${canonical}/${capital.slug}`,
            },
          ]
        : [],
    ),
  };

  return { ranked, snapshots, hasHousePrices, itemListSchema };
}

/** One capital, or its 404. */
export async function loadCapital(slug: string) {
  const capital = getCapital(slug);
  if (!capital) notFound();

  const snapshot = await getCapitalPrices(
    capital.regionCode,
    capital.restOfStateCode,
  );
  // Each is a series object or null, so ?? and || coincide here; ?? is what the
  // lint rule mandates and is the safer default if these ever become numbers.
  const hasSeries = Boolean(
    snapshot?.house ?? snapshot?.unit ?? snapshot?.restOfState,
  );
  if (!hasSeries) await bailOnEmptyRender();

  const house = snapshot?.house ?? null;
  const unit = snapshot?.unit ?? null;
  const restOfState = snapshot?.restOfState ?? null;
  const latest = latestPoint(house);
  const previous = house?.points.at(-2);
  const quarterChange = changePercent(latest, previous);
  const annualChange = changePercent(
    latest,
    yearAgoPoint(house?.points ?? [], latest),
  );
  const stateName = STATE_NAMES[capital.stateCode]!;
  const statePath = `/housing/${stateSlug(capital.stateCode)}`;
  const economyPath = `/economy/${stateSlug(capital.stateCode)}`;
  const pageUrl = `${siteConfig.url}/housing/capitals/${capital.slug}`;
  const rankingLinks = ["NSW", "VIC", "SA"].includes(capital.stateCode)
    ? Object.values(HOUSING_RANKINGS).filter(
        (ranking) => ranking.stateCode === capital.stateCode,
      )
    : [];

  const breadcrumbSchema = [
    { name: "Home", url: siteConfig.url },
    { name: "Housing", url: `${siteConfig.url}/housing` },
    { name: "Capital cities", url: `${siteConfig.url}/housing/capitals` },
    { name: capital.name, url: pageUrl },
  ];
  const datasetSchema = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `${capital.name} established-house transfer prices`,
    description: capital.description,
    url: pageUrl,
    dateModified: latest ? `${latest.period}T00:00:00.000Z` : undefined,
    temporalCoverage: house?.points[0]
      ? `${house.points[0].period.slice(0, 4)}/..`
      : "2002/..",
    spatialCoverage: {
      "@type": "Place",
      name: capital.name,
      addressCountry: "AU",
    },
    creator: {
      "@type": "Organization",
      name: "Australian Bureau of Statistics",
      url: "https://www.abs.gov.au/",
    },
    license: "https://creativecommons.org/licenses/by/4.0/",
    measurementTechnique:
      "Quarterly median of established-house transfers; recent observations may be preliminary and revised",
    variableMeasured: [
      "Established-house transfer median",
      "Attached-dwelling transfer median",
    ],
  };

  return {
    capital, house, unit, restOfState, hasSeries, latest, quarterChange, annualChange,
    stateName, statePath, economyPath, rankingLinks, breadcrumbSchema, datasetSchema,
  };
}
