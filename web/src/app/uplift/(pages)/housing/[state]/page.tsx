import "~/styles/uplift/places.css";
import { notFound, permanentRedirect } from "next/navigation";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getHousingOverview } from "~/app/actions/getHousing";
import { getStateSuburbIndex } from "~/app/actions/getHousingStateIndex";
import { fmtAUD } from "~/app/housing/hub";
import { generateMetadata as current } from "~/app/housing/[state]/page";
import { StateSuburbExplorer } from "~/@/components/housing/state-suburb-explorer-loader";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { signed } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { HousingLines, SuburbDrops } from "~/@/components/uplift/places/lazy";
import { Change, LinkTiles } from "~/@/components/uplift/places/parts";
import { StateDirectory } from "~/@/components/uplift/places/state-directory";
import { StateSwitch } from "~/@/components/uplift/places/state-switch";
import {
  ButtonLink,
  ChartCard,
  FigureStrip,
  Section,
  type Figure,
} from "~/@/components/uplift/primitives";
import { fmtPriceShort } from "~/@/lib/housing/price-scale";
import { buildStateSuburbDirectory } from "~/@/lib/housing/state-suburb-directory";
import {
  STATE_NAMES,
  slugToState,
  stateSlug,
  suburbHref,
  titleCaseName,
} from "~/@/lib/housing/states";
import { statePrices } from "~/@/lib/uplift/places";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/housing/[state]` in the uplift. The current one is app/housing/[state]/page.tsx. */

/** An old address with a page of its own (app/housing/drops), which this route now answers. */
const OLD_DROPS = "drops";

type Params = Parameters<typeof current>[0];

export async function generateMetadata(props: Params) {
  return withShareImage(await current(props), {
    alt: "Australian house prices by suburb — Shorted.com.au",
  });
}

export const revalidate = 86400;
/**
 * No state at build time: the first visitor of each makes it, so the build does not grow twice.
 * The old address that is sent on is made here, because a redirect made on a visit carries its
 * location twice, which some readers take for one address and do not find.
 */
export function generateStaticParams(): Array<{ state: string }> {
  return [{ state: OLD_DROPS }];
}

export default async function StatePage({ params }: Params) {
  const { state } = await params;
  if (state === OLD_DROPS) permanentRedirect("/price-drops");
  const code = slugToState(state);
  if (!code) notFound();
  const name = STATE_NAMES[code]!;
  const slug = stateSlug(code);
  const [directory, overview] = await Promise.all([
    // A failed read leaves the map alone on the page, and the page is not kept.
    getStateSuburbIndex(code)
      .then((suburbs) => buildStateSuburbDirectory(suburbs))
      .catch(async (error: unknown) => {
        console.warn(`[housing/state] suburb index unavailable for ${code}:`, error);
        await bailOnEmptyRender();
        return null;
      }),
    getHousingOverview(""),
  ]);
  const price = statePrices(overview?.metrics ?? []).find(({ stateCode }) => stateCode === code);

  const dearest = directory?.mostExpensive[0];
  const fastest = directory?.fastestGrowing[0];
  const figures: Figure[] = [
    ...(price
      ? [
          {
            label: "Mean price, all homes",
            value: fmtAUD(price.meanPrice),
            sub: (
              <span>
                <Change value={price.yoyPct} /> yr, {signed(price.qoqPct)}% this quarter
              </span>
            ),
          },
        ]
      : []),
    ...(directory?.averageOfMedians
      ? [
          {
            label: "Average suburb median",
            value: fmtPriceShort(directory.averageOfMedians),
            sub: `${directory.pricedCount.toLocaleString("en-AU")} suburbs with a median`,
          },
        ]
      : []),
    ...(dearest
      ? [
          {
            label: "Dearest suburb",
            value: fmtPriceShort(dearest.latestMedianPrice),
            sub: titleCaseName(dearest.salName),
            href: suburbHref(code, dearest),
          },
        ]
      : []),
    ...(fastest
      ? [
          {
            label: "Fastest growing",
            value: `${signed(fastest.yoyPct)}%`,
            sub: titleCaseName(fastest.salName),
            href: suburbHref(code, fastest),
          },
        ]
      : []),
  ];

  return (
    <main
      id="content"
      className="sh-page sh-page--flat"
      data-public-document={directory?.total ? "housing-state-v1" : undefined}
    >
      <LLMMeta
        title={`${name} Suburb House Prices`}
        description={`Median house prices and demographics by suburb across ${name}.`}
        url={`https://shorted.com.au/housing/${slug}`}
        dataSource="ABS Census, state Valuer-General"
        dataFrequency="quarterly / 5-yearly"
        keywords={[`${name} suburb house prices`, "median house price by suburb"]}
      />

      <PageHead
        crumbs={[{ label: "Housing", href: "/housing" }, { label: name }]}
        kicker="Housing"
        title={`${name} suburbs`}
        lead="Suburbs shaded by their latest median house price where available, over an ABS Census base. Hover for demographics, click to open the full profile."
        actions={
          <>
            <ButtonLink href={`/price-drops?state=${slug}`} icon="trend-down">
              Price cuts
            </ButtonLink>
            <ButtonLink href={`/housing/${slug}/council`} icon="institution">
              Councils
            </ButtonLink>
            <StateSwitch stateCode={code} base="/housing" />
          </>
        }
      />

      {figures.length > 0 && <FigureStrip label={`${name} at a glance`} items={figures} />}

      <Section id="suburb-map" title="Every suburb on the map">
        <div className="sh-kept">
          <StateSuburbExplorer stateCode={code} />
        </div>
      </Section>

      {price && (
        <ChartCard
          id="state-price"
          title={`Mean price of all homes in ${name}`}
          sub="ABS Total Value of Dwellings, quarterly"
        >
          <HousingLines
            regionCode={code}
            series={[{ measure: "mean_price", label: name }]}
            label={`${name} mean dwelling price`}
            format="aud"
            zero
          />
        </ChartCard>
      )}

      {directory && <StateDirectory stateCode={code} directory={directory} />}

      <SuburbDrops stateCode={code} title={`${name} suburb prices and movers`} />

      <Section
        id="related-state-context-heading"
        title="Related state context"
        sub="Put these suburb results alongside the rest of the state and the country."
      >
        <LinkTiles
          items={[
            {
              href: `/economy/${slug}`,
              title: `${name} economy`,
              body: "Jobs, demand, trade and state finances, with the ASX companies operating here.",
              icon: "economy",
            },
            {
              href: `/housing/${slug}/council`,
              title: `Every ${name} council`,
              body: "Population, prices, approvals and grants by local government area.",
              icon: "institution",
            },
            {
              href: "/housing",
              title: "National housing dashboard",
              body: "Compare every state.",
              icon: "housing",
            },
            {
              href: `/price-drops?state=${slug}`,
              title: "Asking-price cuts",
              body: `The cuts recorded in ${name}, address by address.`,
              icon: "trend-down",
            },
          ]}
        />
      </Section>
    </main>
  );
}
