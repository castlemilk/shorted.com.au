import "~/styles/uplift/places.css";
import Link from "next/link";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getHousingOverview } from "~/app/actions/getHousing";
import { DESCRIPTION, HOUSING_JSON_LD, TITLE, URL, fmtAUD, housingHub } from "~/app/housing/hub";
import { metadata as current } from "~/app/housing/page";
import { HousingZoomMap } from "~/@/components/housing/housing-zoom-map-loader";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { signed } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Affordability } from "~/@/components/uplift/places/affordability";
import { HousingLines, NearScreen, SuburbDrops } from "~/@/components/uplift/places/lazy";
import {
  Change,
  LinkTiles,
  PageNote,
  SignedBars,
  Sources,
} from "~/@/components/uplift/places/parts";
import { FigureStrip, type Figure } from "~/@/components/uplift/figure-strip";
import { ButtonLink, ChartCard, Delta, Section } from "~/@/components/uplift/primitives";
import { GCCSA_TO_STATE, STATE_NAMES, stateSlug } from "~/@/lib/housing/states";
import { statePrices } from "~/@/lib/uplift/places";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/housing` in the uplift. The current one is app/housing/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "Australian House Prices Tracker — Shorted.com.au",
});

export const revalidate = 21600;

export default async function HousingPage() {
  const overview = await getHousingOverview("");
  const metrics = overview?.metrics ?? [];
  // A failed or cold read must not be kept as the page for the whole window.
  if (metrics.length === 0) await bailOnEmptyRender();

  const { national, dti, index, capitals, asOf, stateStats } = housingHub(overview);
  const states = statePrices(metrics);
  const byYear = [...states].sort((a, b) => b.yoyPct - a.yoyPct);
  const strongest = byYear[0];
  const investors = states.some((state) => state.investorShare !== undefined);

  const figures: Figure[] = [
    ...(national
      ? [
          {
            label: "National mean dwelling",
            value: fmtAUD(national.value),
            sub: (
              <span>
                <Change value={national.yoyPct} /> yr, {signed(national.qoqPct)}% this quarter
              </span>
            ),
          },
        ]
      : []),
    ...(strongest
      ? [
          {
            label: "Strongest year",
            value: `${signed(strongest.yoyPct)}%`,
            sub: STATE_NAMES[strongest.stateCode] ?? strongest.stateCode,
            href: `/housing/${stateSlug(strongest.stateCode)}`,
          },
        ]
      : []),
    ...(dti
      ? [
          {
            label: "Household debt-to-income",
            value: `${dti.value.toFixed(0)}%`,
            sub: (
              <span>
                {/* More debt is the bad direction, as it is on the current page. */}
                <Delta value={dti.yoyPct} unit="pp" decimals={1} /> yr, among the world&apos;s
                highest (RBA)
              </span>
            ),
          },
        ]
      : []),
    ...(index
      ? [
          {
            label: "National dwelling price index",
            value: index.value.toFixed(1),
            sub: "Shorted rebase of ABS prices, first quarter = 100",
          },
        ]
      : []),
  ];

  return (
    <main
      id="content"
      className="sh-page sh-page--flat"
      data-public-document={metrics.length > 0 ? "housing-hub-v1" : undefined}
    >
      {metrics.length === 0 && <span hidden data-isr-shell="empty" />}
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        dataSource="ABS, RBA"
        dataFrequency="monthly and quarterly"
        keywords={[
          "Australian house prices",
          "ABS residential property",
          "household debt to income",
        ]}
      />
      <JsonLd data={HOUSING_JSON_LD} />

      <PageHead
        kicker="Housing"
        title="Australian house prices"
        lead={`National and capital-city dwelling prices, affordability, credit and household balance sheets from the Australian Bureau of Statistics and the Reserve Bank${asOf ? `, as of ${asOf}` : ""}.`}
        art="housing"
        actions={
          <>
            <ButtonLink href="/price-drops" icon="trend-down">
              Price cuts
            </ButtonLink>
            <ButtonLink href="/housing/calculators" icon="calculator">
              Calculators
            </ButtonLink>
          </>
        }
      />

      {metrics.length === 0 ? (
        <PageNote>The house prices did not load. Please try again shortly.</PageNote>
      ) : (
        <>
          {figures.length > 0 && <FigureStrip label="Housing at a glance" items={figures} />}

          <div className="sh-cols sh-cols--wide-left">
            <ChartCard
              id="national-price"
              title="National mean dwelling price"
              sub="ABS Total Value of Dwellings, quarterly"
            >
              <HousingLines
                regionCode="AUS"
                series={[{ measure: "mean_price", label: "Mean dwelling price" }]}
                label="National mean dwelling price"
                format="aud"
                zero
              />
            </ChartCard>
            {byYear.length > 0 && (
              <ChartCard
                id="state-year"
                title="Change over a year"
                sub="Mean price of all homes, by state"
                foot={`Source: ABS${asOf ? `, ${asOf}` : ""}.`}
              >
                <SignedBars
                  label="Change in mean dwelling price over a year, by state"
                  items={byYear.map(({ stateCode, yoyPct }) => ({
                    key: stateCode,
                    name: stateCode,
                    value: yoyPct,
                  }))}
                />
              </ChartCard>
            )}
          </div>

          {states.length > 0 && (
            <Section
              id="state-prices"
              title="Mean price by state"
              sub="Every kind of home, official ABS figures."
            >
              <div className="sh-table-wrap">
                <table className="sh-table">
                  <thead>
                    <tr>
                      <th scope="col">State</th>
                      <th scope="col" className="is-num">
                        Mean price
                      </th>
                      <th scope="col" className="is-num">
                        Quarter
                      </th>
                      <th scope="col" className="is-num">
                        Year
                      </th>
                      {investors && (
                        <th scope="col" className="is-num is-wide">
                          Investor share of loans
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {states.map((state) => (
                      <tr key={state.stateCode}>
                        <th scope="row">
                          <Link href={`/housing/${stateSlug(state.stateCode)}`} prefetch={false}>
                            {STATE_NAMES[state.stateCode]}
                          </Link>
                        </th>
                        <td className="is-num">
                          ${Math.round(state.meanPrice).toLocaleString("en-AU")}
                        </td>
                        <td className="is-num">
                          <Change value={state.qoqPct} />
                        </td>
                        <td className="is-num">
                          <Change value={state.yoyPct} />
                        </td>
                        {investors && (
                          <td className="is-num is-wide">
                            {state.investorShare === undefined
                              ? "–"
                              : `${state.investorShare.toFixed(1)}%`}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}

          <Section
            id="explore-by-state"
            title="Explore by state"
            sub="Shaded by greater-capital median house price. Click a state to fly into its suburbs, and zoom back out."
          >
            <div className="sh-card sh-pl-map sh-kept">
              <NearScreen tall>
                <HousingZoomMap stateStats={stateStats} />
              </NearScreen>
            </div>
          </Section>

          <Section
            id="capital-medians"
            title="Capital-city medians"
            sub="Median price of established house transfers, by greater capital-city area."
            action={{ href: "/housing/capitals", label: "Compare the capitals" }}
          >
            {capitals.length === 0 ? (
              <PageNote>No house-price data available yet.</PageNote>
            ) : (
              <div className="sh-table-wrap">
                <table className="sh-table">
                  <thead>
                    <tr>
                      <th scope="col">City</th>
                      <th scope="col" className="is-num">
                        Median house
                      </th>
                      <th scope="col" className="is-num">
                        Quarter
                      </th>
                      <th scope="col" className="is-num">
                        Year
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {capitals.map((capital) => {
                      const state = GCCSA_TO_STATE[capital.regionCode];
                      const name = capital.regionName.replace("Greater ", "");
                      return (
                        <tr key={capital.regionCode}>
                          <th scope="row">
                            {state ? (
                              <Link href={`/housing/${stateSlug(state)}`} prefetch={false}>
                                {name}
                              </Link>
                            ) : (
                              name
                            )}
                          </th>
                          <td className="is-num">{fmtAUD(capital.value)}</td>
                          <td className="is-num">
                            <Change value={capital.qoqPct} />
                          </td>
                          <td className="is-num">
                            <Change value={capital.yoyPct} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <SuburbDrops title="Biggest price drops by suburb" limit={25} />

          <LinkTiles
            wide
            items={[
              {
                href: "/price-drops",
                title: "Price drops by state, suburb and agency",
                body: "Where asking prices are falling: cuts ranked by state, suburb, individual address and real-estate agency, tracked daily from live portal listings.",
                icon: "trend-down",
              },
              {
                href: "/housing/calculators",
                title: "Home loan and deposit calculators",
                body: "Simulate repayments with extras and an offset, see rate-shock scenarios, count the years to a deposit, and estimate stamp duty in every state.",
                icon: "calculator",
              },
              {
                href: "/housing/rankings",
                title: "Suburb rankings",
                body: "The dearest, cheapest and fastest-growing suburbs in each state with a Valuer-General price feed.",
                icon: "list",
              },
            ]}
          />

          <div className="sh-pl-charts">
            <ChartCard
              id="dti-chart"
              title="Household debt-to-income"
              sub="RBA Table E2, quarterly"
            >
              <HousingLines
                regionCode="AUS"
                series={[{ measure: "debt_to_income", label: "Debt-to-income" }]}
                label="Household debt to income ratio"
                format="percent"
              />
            </ChartCard>
            <ChartCard
              id="index-chart"
              title="National dwelling price index"
              sub="Shorted-derived from ABS RES_DWELL_ST, earliest quarter = 100, CC BY 4.0"
            >
              <HousingLines
                regionCode="AUS"
                series={[{ measure: "price_index_derived", label: "Price index" }]}
                label="National dwelling price index"
                format="index"
              />
            </ChartCard>
          </div>

          <Affordability />
        </>
      )}

      <LinkTiles
        wide
        items={[
          {
            href: "/features/the-widow-maker",
            over: "Featured investigation",
            title: "Why betting against Australian housing keeps failing",
            body: "The tax settings, bank credit and global cautionary tales behind Australia's widow-maker trade.",
          },
          {
            href: "/economy",
            over: "Looking for the broader picture?",
            title: "The Australian economy dashboard",
            body: "Rates, prices, jobs, trade and the world prices behind them.",
          },
        ]}
      />

      <Sources>
        Sources: Australian Bureau of Statistics (Residential Dwellings, Lending, CPI and WPI) and
        Reserve Bank of Australia Tables D1, E1, E2, F1.1 and F6 (CC BY 4.0). Monthly and quarterly
        series; the most recent period may be preliminary. Not financial advice.
      </Sources>
    </main>
  );
}
