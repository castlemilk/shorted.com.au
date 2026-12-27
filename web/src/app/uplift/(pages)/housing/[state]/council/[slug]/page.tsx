import "~/styles/uplift/places.css";
import { loadCouncil } from "~/app/housing/[state]/council/[slug]/load-council";
import { generateMetadata as current } from "~/app/housing/[state]/council/[slug]/page";
import { CouncilHubMap } from "~/@/components/housing/council/council-client";
import {
  CouncilFinances,
  CouncilWebsite,
  Neighbours,
  PeopleAndHousing,
  Representation,
  Rollups,
  SourcesLine,
} from "~/@/components/housing/council/council-sections";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { CouncilCuts, MemberSuburbs } from "~/@/components/uplift/places/council";
import { GivenLines, NearScreen } from "~/@/components/uplift/places/lazy";
import { Facts, Notice, PageNote } from "~/@/components/uplift/places/parts";
import { ChartCard, Section, TextLink } from "~/@/components/uplift/primitives";
import {
  SITE,
  councilIndexPath,
  councilJsonLd,
  fmtInt,
  fmtMonth,
} from "~/@/lib/housing/council-page";
import { stateSlug } from "~/@/lib/housing/states";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/housing/[state]/council/[slug]` in the uplift. The current one is app/housing/[state]/council/[slug]/page.tsx. */

type Params = Parameters<typeof current>[0];

export async function generateMetadata(props: Params) {
  return withShareImage(await current(props), { alt: "Council profile — Shorted.com.au" });
}

export const revalidate = 604800;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ state: string; slug: string }> {
  return [];
}

export default async function CouncilPage({ params }: Params) {
  const { state: place, slug } = await params;
  const loaded = await loadCouncil({ state: place, slug });
  if (!loaded) {
    return (
      <main id="content" className="sh-page sh-page--flat">
        <PageHead
          crumbs={[
            { label: "Housing", href: "/housing" },
            { label: "Councils", href: `/housing/${place}/council` },
          ]}
          title="Council profile"
        />
        <PageNote>This council did not load. Please try again shortly.</PageNote>
      </main>
    );
  }
  const { code, profile, summary, council, suburbs, neighbours, stateName, pageUrl } = loaded;
  const { note, charts, facts, dominant } = loaded;
  const state = stateSlug(code);
  const residents =
    summary.population > 0
      ? `${fmtInt(summary.population)} residents (ABS estimated resident population, 30 June ${summary.erpYear})`
      : "";
  const area = summary.areaSqkm !== undefined ? `${fmtInt(summary.areaSqkm)} km²` : "";

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: SITE },
          { name: "Housing", url: `${SITE}/housing` },
          { name: stateName, url: `${SITE}/housing/${state}` },
          { name: "Councils", url: `${SITE}${councilIndexPath(code)}` },
          { name: summary.displayName, url: pageUrl },
        ]}
      />
      <JsonLd data={councilJsonLd(profile, code)} />

      <PageHead
        crumbs={[
          { label: "Housing", href: "/housing" },
          { label: stateName, href: `/housing/${state}` },
          { label: "Councils", href: councilIndexPath(code) },
          { label: summary.displayName },
        ]}
        kicker={
          summary.kind === "council" ? `${stateName} council` : `${stateName}, unincorporated area`
        }
        title={summary.displayName}
        lead={
          <>
            {[residents, area].filter(Boolean).join(" across ")}
            {dominant > 0 && `, ${fmtInt(dominant)} suburb${dominant === 1 ? "" : "s"}`}.
            {council.website && (
              <>
                {" "}
                Council website: <CouncilWebsite website={council.website} />.
              </>
            )}
            {summary.dataThrough && ` Council series run to ${fmtMonth(summary.dataThrough)}.`}
          </>
        }
      />

      {note && <Notice>{note}</Notice>}

      <Facts
        columns
        items={facts.map(({ label, value, note: from }) => ({
          label,
          value: <span className="sh-pl-big sh-num">{value}</span>,
          note: from,
        }))}
      />

      <MemberSuburbs stateCode={code} suburbs={suburbs} councilName={summary.displayName} />

      {suburbs.length > 0 && (
        <Section id="council-area" title="On the map">
          <div className="sh-card sh-pl-map sh-kept">
            <NearScreen tall>
              <CouncilHubMap
                stateCode={code}
                lgaCode={summary.lgaCode}
                councilName={summary.displayName}
                suburbs={suburbs.map(({ salCode, salName, postcode, share, dominant: most }) => ({
                  salCode,
                  salName,
                  postcode,
                  share,
                  dominant: most,
                }))}
                neighbourCodes={neighbours
                  .filter(({ sharesBorder, stateCode }) => sharesBorder && stateCode === code)
                  .map(({ lgaCode }) => lgaCode)}
              />
            </NearScreen>
          </div>
        </Section>
      )}

      <CouncilCuts stateCode={code} drops={profile.priceDrops} />

      {charts.length > 0 && (
        <Section
          id="trends"
          title="Trends"
          sub="Council-level series. Each chart names its source and period."
        >
          <div className="sh-pl-charts">
            {charts.map(({ key, title, note: from, format, lines }) => (
              <ChartCard key={key} id={`trend-${key}`} title={title} sub={from}>
                <GivenLines
                  lines={lines}
                  label={`${summary.displayName}: ${title}`}
                  format={{ of: "housing", as: format }}
                />
              </ChartCard>
            ))}
          </div>
        </Section>
      )}

      <div className="sh-kept sh-pl-kept">
        <PeopleAndHousing council={council} />
        <CouncilFinances council={council} />
        {profile.rollup && (
          <Rollups
            stateCode={code}
            rollup={profile.rollup}
            pricedPeriods={suburbs
              .filter(({ dominant: most, vgMedian, vgMedianPeriod }) =>
                Boolean(most && vgMedian !== undefined && vgMedianPeriod),
              )
              .map(({ vgMedianPeriod }) => vgMedianPeriod)}
          />
        )}
        <Representation
          federal={profile.federalElectorates ?? []}
          state={profile.stateDistricts ?? []}
        />
        <Neighbours neighbours={neighbours} stateCode={code} />
      </div>

      <p className="sh-muted">
        {code === "ACT" ? (
          <>
            Explore the territory’s suburbs on the{" "}
            <TextLink href={`/housing/${state}`}>{stateName} suburb map</TextLink>.
          </>
        ) : (
          <>
            Compare it with every {stateName} council on the{" "}
            <TextLink href={`/housing/${state}?level=council`}>council map</TextLink> or the{" "}
            <TextLink href={councilIndexPath(code)}>{stateName} council list</TextLink>.
          </>
        )}
      </p>
      <div className="sh-kept">
        <SourcesLine profile={profile} />
      </div>
    </main>
  );
}
