import "~/styles/uplift/places.css";
import { formatPeriod, loadCapital } from "~/app/housing/capitals/capital-prices";
import { generateMetadata as current } from "~/app/housing/capitals/[slug]/page";
import { formatHousingMoney } from "~/@/components/housing/housing-ranking-table";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { GivenLines } from "~/@/components/uplift/places/lazy";
import { Change, LinkGroups, Notice, PageNote } from "~/@/components/uplift/places/parts";
import { FigureStrip, type Figure } from "~/@/components/uplift/figure-strip";
import { ChartCard, Section } from "~/@/components/uplift/primitives";
import { CAPITALS } from "~/@/lib/housing/capitals";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/housing/capitals/[slug]` in the uplift. The current one is app/housing/capitals/[slug]/page.tsx. */

type Params = Parameters<typeof current>[0];

export async function generateMetadata(props: Params) {
  return withShareImage(await current(props), {
    alt: "Australian capital median house price — Shorted.com.au",
  });
}

export const revalidate = 86400;
export const maxDuration = 60;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

const AUD = { of: "housing", as: "aud" } as const;

export default async function CapitalDetailPage({ params }: Params) {
  const { slug } = await params;
  const {
    capital,
    house,
    unit,
    restOfState,
    hasSeries,
    latest,
    quarterChange,
    annualChange,
    stateName,
    statePath,
    economyPath,
    rankingLinks,
    breadcrumbSchema,
    datasetSchema,
  } = await loadCapital(slug);
  const peak = [...(house?.points ?? [])].sort((a, b) => b.value - a.value)[0];
  const unitLatest = unit?.points.at(-1);

  const figures: Figure[] = [
    {
      label: "Latest median",
      value: latest ? formatHousingMoney(latest.value) : "–",
      sub: latest ? formatPeriod(latest.period) : "No house series",
    },
    {
      label: "Quarterly change",
      value: <Change value={quarterChange} />,
      sub: "Versus previous quarter",
    },
    {
      label: "Annual change",
      value: <Change value={annualChange} />,
      sub: "Versus the same quarter a year earlier",
    },
    ...(latest && peak && peak.value > latest.value
      ? [
          {
            label: "Below its peak",
            value: `${((1 - latest.value / peak.value) * 100).toFixed(1)}%`,
            sub: `${formatHousingMoney(peak.value)} in ${formatPeriod(peak.period)}`,
          },
        ]
      : unitLatest
        ? [
            {
              label: "Attached dwellings",
              value: formatHousingMoney(unitLatest.value),
              sub: formatPeriod(unitLatest.period),
            },
          ]
        : []),
  ];

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema items={breadcrumbSchema} />
      <JsonLd data={datasetSchema} />

      <PageHead
        crumbs={[
          { label: "Housing", href: "/housing" },
          { label: "Capital cities", href: "/housing/capitals" },
          { label: capital.name },
        ]}
        kicker="Capital city prices"
        title={capital.h1}
        lead={capital.dek}
      />

      {hasSeries ? (
        <>
          <FigureStrip label={`${capital.name} latest house price measures`} items={figures} />
          {latest?.isPreliminary && (
            <Notice>
              The latest ABS observation is preliminary and may be revised in a later quarterly
              release.
            </Notice>
          )}

          {house && (
            <ChartCard
              id="history"
              title="Established house price history"
              sub={`Quarterly median transfer price across ${capital.name}. The ABS publishes this series from the March quarter of 2002.`}
              foot="Source: ABS."
            >
              <GivenLines
                lines={[{ label: "Established houses", points: house.points }]}
                label={`${capital.name} established house price history`}
                format={AUD}
                height={340}
              />
            </ChartCard>
          )}

          <div className="sh-pl-charts">
            {house && unit && (
              <ChartCard
                id="dwelling-comparison"
                title="House versus unit prices"
                sub="Established houses and attached dwellings are separate ABS transfer series; the gap is not a like-for-like valuation."
                foot="Source: ABS."
              >
                <GivenLines
                  lines={[
                    { label: "Established houses", points: house.points },
                    { label: "Attached dwellings", points: unit.points },
                  ]}
                  label={`${capital.name} house and unit price comparison`}
                  format={AUD}
                />
              </ChartCard>
            )}
            {capital.restOfStateCode && house && restOfState && (
              <ChartCard
                id="regional-comparison"
                title={`${capital.name} versus Rest of ${stateName}`}
                sub="The same established-house transfer measure across the capital region and the ABS rest-of-state region."
                foot="Source: ABS."
              >
                <GivenLines
                  lines={[
                    { label: capital.name, points: house.points },
                    { label: `Rest of ${stateName}`, points: restOfState.points },
                  ]}
                  label={`${capital.name} and Rest of ${stateName} house price comparison`}
                  format={AUD}
                />
              </ChartCard>
            )}
          </div>
          {!capital.restOfStateCode ? (
            <Notice>
              The ACT is a territory-wide ABS region. There is no separate rest-of-territory series,
              so no regional counterpart is fabricated here.
            </Notice>
          ) : (
            !(house && restOfState) && (
              <Notice>
                The rest-of-state comparison is temporarily unavailable; the capital series remains
                available above.
              </Notice>
            )
          )}
        </>
      ) : (
        <PageNote>
          Capital price history is temporarily unavailable; this route will retry automatically
          rather than cache an empty snapshot.
        </PageNote>
      )}

      <Section id="about" title="What this ABS median measures">
        <div className="sh-pl-prose">
          <p>{capital.blurb}</p>
          <p>
            Source: Australian Bureau of Statistics (ABS). Licensed under{" "}
            <a className="sh-lnk" href="https://creativecommons.org/licenses/by/4.0/">
              CC BY 4.0
            </a>
            . Preliminary status is supplied with each observation and retained in this page’s
            cached snapshot.
          </p>
        </div>
      </Section>

      <Section id="related-capitals" title="More housing and economic context">
        <LinkGroups
          groups={[
            {
              title: "Around this page",
              links: [
                { href: statePath, label: `${stateName} housing` },
                { href: economyPath, label: `${stateName} economy` },
                { href: "/housing/capitals", label: "All capital city prices" },
              ],
            },
            {
              title: `${stateName} suburb rankings`,
              links: rankingLinks.map((ranking) => ({
                href: `/housing/rankings/${ranking.slug}`,
                label: ranking.h1,
              })),
            },
            {
              title: "Other capitals",
              links: CAPITALS.filter((other) => other.slug !== capital.slug).map((other) => ({
                href: `/housing/capitals/${other.slug}`,
                label: other.name,
              })),
            },
          ]}
        />
      </Section>
    </main>
  );
}
