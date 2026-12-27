import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { SuburbBannerMap } from "~/@/components/housing/suburb-banner-map";
import { SuburbCouncilCard } from "~/@/components/housing/suburb-council-card";
import { SuburbDistributionPanels } from "~/@/components/housing/suburb-distribution-card";
import { SuburbHazardCard } from "~/@/components/housing/suburb-hazard-card";
import {
  SuburbHousingStockCard,
  SuburbWhoLivesHereCard,
} from "~/@/components/housing/suburb-household-card";
import { SuburbListingEstimate } from "~/@/components/housing/suburb-listing-estimate";
import { SuburbLocatorMap } from "~/@/components/housing/suburb-locator-map";
import { SuburbPlanningCard } from "~/@/components/housing/suburb-planning-card";
import { SeifaProfile, SourcesLine } from "~/@/components/housing/suburb-profile";
import { RecentPriceDrops } from "~/@/components/housing/suburb-recent-price-drops-loader";
import { SuburbPoliticianPropertyCard } from "~/@/components/politicians/suburb-politician-property-card-loader";
import { planningCreditIds } from "~/@/lib/housing/planning-sources";
import { publishableNbnTech } from "~/@/lib/housing/highlight-metrics";
import { priceSeriesGap } from "~/@/lib/housing/price-coverage";
import { fmtPriceShort } from "~/@/lib/housing/price-scale";
import { STATE_NAMES, suburbHref } from "~/@/lib/housing/states";
import {
  crimeLabel,
  fmtAUD,
  fmtMoney,
  fmtPeriod,
  fyLabel,
  quarterLabel,
  suburbAmenities,
  suburbCulture,
  suburbPeople,
  suburbReferences,
  suburbRepresentation,
  suburbSchools,
  type CompareRef,
  type SuburbTile,
} from "~/@/lib/housing/suburb-facts";
import type { SuburbPageGeometry } from "~/@/lib/housing/suburb-geometry.server";
import { ordinal, type SuburbContext } from "~/@/lib/housing/suburb-stats";
import type { GetSuburbProfileResponse, SuburbSummary } from "~/gen/shorts/v1alpha1/housing_pb";
import { BarList } from "../page/bar-list";
import type { Figure } from "../figure-strip";
import { ChartCard, Section } from "../primitives";
import { HousingLines } from "./lazy";
import { Change, Facts, PlaceList } from "./parts";

const EMPTY = "—";

export interface SuburbProps {
  stateCode: string;
  salCode: string;
  profile: Omit<GetSuburbProfileResponse, "summary"> & { summary: SuburbSummary };
  context: SuburbContext | undefined;
  geometry: SuburbPageGeometry | null | undefined;
}

/** The median, then where the suburb stands in its state on what can be ranked. */
export function suburbFigures({ stateCode, profile, context }: SuburbProps): Figure[] {
  const { summary, demographics } = profile;
  const priced = summary.latestMedianPrice > 0;
  const asOf = fmtPeriod(summary.latestPeriod?.seconds);
  const income = demographics?.medianWeeklyHhdIncome ?? 0;
  const amenity = summary.amenities?.amenityDensityScore ?? 0;
  const rank = (
    ranked: { pct: number; n: number } | null | undefined,
    population: string,
  ): string | undefined =>
    ranked
      ? `${ordinal(ranked.pct)} percentile of ${ranked.n.toLocaleString("en-AU")} ${population}`
      : undefined;
  return [
    priced
      ? {
          label: "Median house price",
          value: fmtAUD(summary.latestMedianPrice),
          sub: (
            <span>
              {summary.yoyPct !== 0 && (
                <>
                  <Change value={summary.yoyPct} /> yr{asOf && ", "}
                </>
              )}
              {asOf}
            </span>
          ),
        }
      : {
          label: "Median house price",
          value: "Not tracked",
          sub: "No published median for this suburb",
        },
    ...(context?.price
      ? [
          {
            label: "Price rank",
            value: ordinal(context.price.pct),
            sub: `percentile of ${context.price.n.toLocaleString("en-AU")} priced ${stateCode} suburbs`,
          },
        ]
      : []),
    ...(income > 0
      ? [
          {
            label: "Household income, a week",
            value: fmtMoney(income),
            sub: rank(context?.income, `${stateCode} suburbs`) ?? "ABS Census",
          },
        ]
      : []),
    ...(amenity > 0
      ? [
          {
            label: "Amenity score",
            value: `${Math.round(amenity)}/100`,
            sub: rank(context?.amenity, `rated ${stateCode} suburbs`),
          },
        ]
      : []),
  ];
}

function Compare({
  title,
  name,
  value,
  refs,
  format,
  deltas,
}: {
  title: string;
  name: string;
  value: number;
  refs: readonly CompareRef[];
  format: (value: number) => string;
  deltas?: boolean;
}) {
  if (value <= 0) return null;
  const others = refs.filter((ref) => ref.value > 0);
  return (
    <div className="sh-pl-compare">
      <h3>{title}</h3>
      <BarList
        label={title}
        mark="here"
        items={[
          { key: "here", name: <span>{name}</span>, value, text: format(value) },
          ...others.map((ref) => ({
            key: ref.label,
            name: ref.href ? (
              <Link href={ref.href} prefetch={false}>
                {ref.label}
              </Link>
            ) : (
              <span>{ref.label}</span>
            ),
            value: ref.value,
            text: format(ref.value),
          })),
        ]}
      />
      {deltas && others.length > 0 && (
        <p>
          {name} is{" "}
          {others.map((ref, index) => {
            const gap = Math.round((value / ref.value - 1) * 100);
            return (
              <span key={ref.label}>
                {index > 0 && ", and "}
                {gap === 0 ? "level with" : `${Math.abs(gap)}% ${gap > 0 ? "above" : "below"}`}{" "}
                {ref.label}
              </span>
            );
          })}
          .
        </p>
      )}
    </div>
  );
}

const tiles = (items: readonly SuburbTile[]): ComponentProps<typeof Facts>["items"] =>
  items
    .filter(({ value }) => value !== EMPTY)
    .map(({ label, value, delta }) => ({ label, value, note: delta?.text }));

function Kept({ children }: { children: ReactNode }) {
  return <div className="sh-kept sh-pl-kept">{children}</div>;
}

/**
 * One suburb, from what the server already holds. Two parts stay in the browser, as they do on
 * the current page: the price chart, and what the listing crawl and the registers of interests
 * must be able to withdraw at once.
 */
export function Suburb({ stateCode, salCode, profile, context, geometry }: SuburbProps) {
  const { summary, demographics: people, baselines, council } = profile;
  const stateName = STATE_NAMES[stateCode] ?? summary.stateCode;
  const priced = summary.latestMedianPrice > 0;
  // A region code alone is not a price series: only a published median proves there is one.
  const chartRegion = priced ? summary.regionCode : "";
  const gap = priceSeriesGap(stateCode, stateName, summary.salName);
  const { priceRefs, incomeRefs } = suburbReferences(baselines, stateCode);
  const around = tiles(suburbPeople(people, baselines?.stateMedianWeeklyHhdIncome, stateCode));
  const amenities = summary.amenities;
  const nearby = amenities
    ? suburbAmenities(
        amenities,
        publishableNbnTech(summary.dominantNbnTech, people?.population ?? 0) ?? undefined,
      )
    : null;
  const schools = amenities ? suburbSchools(amenities) : null;
  const culture = people ? suburbCulture(people) : null;
  const members = suburbRepresentation(summary);
  const crime = profile.crime?.stats ?? [];
  const compares =
    Boolean(context?.priceDist ?? context?.incomeDist) ||
    priced ||
    (people?.medianWeeklyHhdIncome ?? 0) > 0;

  return (
    <>
      <div className="sh-cols sh-cols--wide-left">
        <ChartCard
          id="suburb-price"
          title="Median house price"
          foot={
            chartRegion
              ? `Rolling median of settled transfers, state Valuer-General open data (CC BY 4.0).${
                  baselines?.stateMedianPrice
                    ? ` Median of ${stateName} suburb medians: ${fmtPriceShort(baselines.stateMedianPrice)}.`
                    : ""
                }`
              : undefined
          }
        >
          {chartRegion ? (
            <HousingLines
              regionCode={chartRegion}
              dwellingType="house"
              series={[{ measure: "median_price", label: summary.salName }]}
              label={`${summary.salName} median house price`}
              format="aud"
              zero
            />
          ) : (
            <>
              <div className="sh-pl-gap">
                <p>{gap.headline}</p>
                <p>
                  {gap.detail}
                  {baselines?.capitalMedianPrice
                    ? ` ABS median established-house price, ${baselines.capitalRegionName}: ${fmtPriceShort(baselines.capitalMedianPrice)}${
                        baselines.restOfStateMedianPrice
                          ? `; ${baselines.restOfStateRegionName}: ${fmtPriceShort(baselines.restOfStateMedianPrice)}`
                          : ""
                      }.`
                    : ""}
                </p>
              </div>
              <Kept>
                <SuburbListingEstimate
                  stats={profile.listingStats}
                  suburbName={summary.salName}
                  fmt={fmtAUD}
                />
              </Kept>
            </>
          )}
        </ChartCard>
        <div className="sh-pl-where">
          <Kept>
            <SuburbLocatorMap
              stateCode={stateCode}
              salCode={salCode}
              salName={summary.salName}
              model={geometry?.stateLocator}
            />
          </Kept>
          {geometry?.locator && (
            <div className="sh-card sh-pl-outline">
              <SuburbBannerMap model={geometry.locator} />
            </div>
          )}
        </div>
      </div>

      {compares && (
        <Section
          id="compares"
          title="How it compares"
          sub={`Percentiles rank this suburb against ${stateName} suburbs that carry the metric, never across states, and never against suburbs where it is missing.`}
        >
          <div className="sh-card sh-pl-compares">
            <div>
              {priced && (
                <Compare
                  title="Median house price"
                  name={summary.salName}
                  value={summary.latestMedianPrice}
                  refs={priceRefs}
                  format={fmtAUD}
                  deltas
                />
              )}
              <Compare
                title="Household income, a week"
                name={summary.salName}
                value={people?.medianWeeklyHhdIncome ?? 0}
                refs={incomeRefs}
                format={fmtMoney}
              />
            </div>
            {context && (
              <Kept>
                <SuburbDistributionPanels
                  priceDist={context.priceDist}
                  pricePct={context.price?.pct ?? null}
                  incomeDist={context.incomeDist}
                  incomePct={context.income?.pct ?? null}
                  fmtPrice={fmtPriceShort}
                  fmtIncome={fmtMoney}
                  censusYear={people?.censusYear}
                />
              </Kept>
            )}
            <p className="sh-pl-foot">
              {priceRefs.length > 0 &&
                `Price references are ABS median established-house transfer prices${
                  baselines?.absMedianPeriod
                    ? ` for the ${quarterLabel(baselines.absMedianPeriod)} quarter`
                    : ""
                } (CC BY 4.0); the suburb figure is a Valuer-General median over a different window, so read the gap as indicative. `}
              Income references are the Census 2021 median of the middle suburb in {stateName} and
              nationally, not a household-weighted median.
            </p>
          </div>
        </Section>
      )}

      <div className="sh-pl-lists">
        <PlaceList
          title={context?.nearbyBasis === "postcode" ? "Nearby suburbs" : "Comparable suburbs"}
          sub={
            context?.nearbyBasis === "postcode"
              ? "Same postcode."
              : `Closest by median house price across ${stateCode}.`
          }
          rows={(context?.nearby ?? []).map((near) => ({
            key: near.salCode,
            name: near.salName,
            href: suburbHref(stateCode, near),
            value: near.latestMedianPrice > 0 ? fmtPriceShort(near.latestMedianPrice) : "–",
            note:
              near.latestMedianPrice > 0 && near.yoyPct !== 0 ? (
                <Change value={near.yoyPct} />
              ) : undefined,
          }))}
        />
        <PlaceList
          title="Similar suburbs"
          sub="Closest demographic and amenity profile, nationally."
          rows={(profile.similar ?? []).map((other) => ({
            key: other.salCode,
            name: other.salName,
            href: suburbHref(other.stateCode, { salName: other.salName, postcode: "" }),
            sub: other.stateCode,
            value:
              other.latestMedianPrice > 0
                ? fmtPriceShort(other.latestMedianPrice)
                : `${Math.round(other.similarity * 100)}% match`,
          }))}
        />
      </div>

      {/* The crawl's own region, priced or not: its listings are unrelated to the official series. */}
      <Kept>
        <RecentPriceDrops salCode={salCode} regionCode={summary.regionCode || undefined} />
      </Kept>

      {around.length > 0 && (
        <Section id="people" title="People and housing">
          <Facts columns items={around} />
        </Section>
      )}

      <Kept>
        <SuburbWhoLivesHereCard d={people} state={baselines?.stateCensus} stateCode={stateCode} />
        <SuburbHousingStockCard d={people} state={baselines?.stateCensus} stateCode={stateCode} />
        <SeifaProfile seifa={summary.seifa} stateName={stateName} />
        <SuburbHazardCard
          elevation={profile.elevation}
          hazards={profile.hazards}
          stateCode={stateCode}
          salCode={salCode}
        />
        <SuburbPlanningCard planning={profile.planning} stateCode={stateCode} salCode={salCode} />
      </Kept>

      {nearby && (
        <Section id="amenities" title="Local amenities">
          <Facts
            columns
            items={tiles(nearby.tiles)}
            foot={
              <>
                {nearby.brands && `Grocery mix: ${nearby.brands}. `}
                Amenity counts via{" "}
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  © OpenStreetMap contributors
                </a>{" "}
                (ODbL) and Geoscience Australia HealthDirect (CC BY 4.0). Distance to coast derived
                from ABS state boundaries (CC BY 4.0).
              </>
            }
          />
        </Section>
      )}

      {(culture ?? schools ?? members) && (
        <div className="sh-pl-charts">
          {culture && (
            <Section id="culture" title="Culture and community">
              <Facts items={culture} />
            </Section>
          )}
          {schools && (
            <Section id="schools" title="Schools by sector">
              <Facts
                items={schools}
                foot="School sector and type: ACARA (Australian Curriculum, Assessment and Reporting Authority), School Location dataset."
              />
            </Section>
          )}
          {members && (
            <Section id="representation" title="Representation">
              <Facts items={members} />
            </Section>
          )}
          {council?.lgaName && (
            <Kept>
              <SuburbCouncilCard council={council} overlaps={profile.councilOverlaps} />
            </Kept>
          )}
        </div>
      )}
      {!(culture ?? schools ?? members) && council?.lgaName && (
        <Kept>
          <SuburbCouncilCard council={council} overlaps={profile.councilOverlaps} />
        </Kept>
      )}

      {crime.length > 0 && (
        <Section id="crime" title="Crime and safety">
          <div className="sh-table-wrap">
            <table className="sh-table">
              <caption>
                {fyLabel(crime[0]!.fyEnding)}, 2-yr pooled. Recorded incidents: NSW Bureau of Crime
                Statistics and Research (BOCSAR); adjusted to the ABS Crime Victimisation Survey;
                ABS ERP population denominator. All CC BY 4.0. Percentile is the population-weighted
                rank <b>among suburbs in the same state</b>: higher means more reported crime. Ranks
                are never compared across states, because each police force counts offences under
                its own rules.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Offence</th>
                  <th scope="col" className="is-num">
                    Per 100,000 people
                  </th>
                  <th scope="col" className="is-num">
                    Percentile in {stateCode}
                  </th>
                </tr>
              </thead>
              <tbody>
                {crime.map((offence) => (
                  <tr key={offence.crimeType}>
                    <th scope="row">{crimeLabel(offence.crimeType)}</th>
                    <td className="is-num">
                      {Math.round(offence.ratePer100k).toLocaleString("en-AU")}
                    </td>
                    <td className="is-num">
                      <span className="sh-pl-rank" aria-hidden>
                        <i style={{ width: `${Math.min(100, Math.max(0, offence.pctRank))}%` }} />
                      </span>
                      {ordinal(offence.pctRank)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {/* Last, because it appears only where a member has declared property here. */}
      <Kept>
        <SuburbPoliticianPropertyCard salCode={salCode} />
      </Kept>

      <Kept>
        <SourcesLine
          censusYear={people?.censusYear}
          hasCensus={Boolean(people?.population ?? people?.medianWeeklyHhdIncome)}
          hasPrice={priced}
          hasAmenities={Boolean(
            amenities?.schoolsTotal ?? amenities?.supermarketsTotal ?? amenities?.parksCount,
          )}
          hasSchoolSectors={Boolean(
            amenities &&
              amenities.schoolsGov + amenities.schoolsCatholic + amenities.schoolsIndependent > 0,
          )}
          hasFederal={Boolean(summary.federalDivision)}
          hasStateMember={Boolean(summary.stateMember)}
          hasTerrain={profile.elevation?.elevationMedianM !== undefined}
          hasWaterObservations={profile.hazards?.waterObservedSharePct !== undefined}
          statutoryHazardSources={[
            profile.hazards?.floodSource,
            profile.hazards?.bushfireSource,
          ].filter((source): source is string => Boolean(source))}
          planningSources={planningCreditIds(profile.planning)}
          stateName={stateName}
        />
      </Kept>
    </>
  );
}
