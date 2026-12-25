import "~/styles/uplift/places.css";
import Link from "next/link";
import {
  changePercent,
  formatPeriod,
  loadCapitals,
  yearAgoPoint,
} from "~/app/housing/capitals/capital-prices";
import { metadata as current } from "~/app/housing/capitals/page";
import { formatHousingMoney } from "~/@/components/housing/housing-ranking-table";
import { JsonLd } from "~/@/components/seo/json-ld";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Change, MarkedBars, PageNote, Sources } from "~/@/components/uplift/places/parts";
import { ChartCard, Section } from "~/@/components/uplift/primitives";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/housing/capitals` in the uplift. The current one is app/housing/capitals/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "Australian capital city median house prices — Shorted.com.au",
});

export const revalidate = 21600;

export default async function CapitalCitiesPage() {
  const { ranked, snapshots, hasHousePrices, itemListSchema } = await loadCapitals();
  const rows = ranked.map(({ capital, house, unit }) => {
    const points =
      snapshots.find((entry) => entry.capital.slug === capital.slug)?.snapshot?.house?.points ?? [];
    return {
      capital,
      house,
      unit,
      quarter: changePercent(house, points.at(-2)),
      year: changePercent(house, yearAgoPoint(points, house)),
      spread: house && unit ? house.value - unit.value : undefined,
    };
  });
  const latest = rows.find(({ house }) => house)?.house;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <JsonLd data={itemListSchema} />

      <PageHead
        crumbs={[{ label: "Housing", href: "/housing" }, { label: "Capital cities" }]}
        kicker="Housing"
        title="Median house price by capital city"
        lead="Eight official capital-region medians, ranked by the latest quarterly price for established-house transfers, with the attached-dwelling median beside each."
      />

      {hasHousePrices ? (
        <>
          <ChartCard
            id="capital-medians"
            title="Median price, houses and attached dwellings"
            sub="The bar is established houses. The mark on it is attached dwellings."
            foot={latest ? `Source: ABS, ${formatPeriod(latest.period)}.` : "Source: ABS."}
          >
            <MarkedBars
              label="Capital city house prices"
              markLabel="attached dwellings"
              format={formatHousingMoney}
              items={rows.flatMap(({ capital, house, unit }) =>
                house
                  ? [
                      {
                        key: capital.slug,
                        name: capital.name.replace("Greater ", ""),
                        value: house.value,
                        mark: unit?.value,
                      },
                    ]
                  : [],
              )}
            />
          </ChartCard>

          <Section id="capital-changes" title="Change by city" sub="Dearest first.">
            <div className="sh-table-wrap">
              <table className="sh-table">
                <thead>
                  <tr>
                    <th scope="col" className="is-num is-wide">
                      Rank
                    </th>
                    <th scope="col">City</th>
                    <th scope="col" className="is-num">
                      Established houses
                    </th>
                    <th scope="col" className="is-num is-wide">
                      Quarter
                    </th>
                    <th scope="col" className="is-num">
                      Year
                    </th>
                    <th scope="col" className="is-num is-wide">
                      Attached dwellings
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ capital, house, unit, quarter, year, spread }, index) => (
                    <tr key={capital.slug}>
                      <td className="is-num is-wide">{house ? index + 1 : "–"}</td>
                      <th scope="row">
                        <Link href={`/housing/capitals/${capital.slug}`} prefetch={false}>
                          {capital.name}
                        </Link>
                        <span className="sh-pl-code">{capital.stateCode}</span>
                        <span className="sh-pl-under">
                          {spread === undefined
                            ? "Unit comparison unavailable"
                            : spread >= 0
                              ? `House premium ${formatHousingMoney(spread)}`
                              : `Attached-dwelling premium ${formatHousingMoney(-spread)}`}
                        </span>
                      </th>
                      <td className="is-num">
                        {house ? formatHousingMoney(house.value) : "Unavailable"}
                        {house?.isPreliminary && <span className="sh-pl-under">Preliminary</span>}
                        {!house && <span className="sh-pl-under">Awaiting data</span>}
                      </td>
                      <td className="is-num is-wide">
                        <Change value={quarter} />
                      </td>
                      <td className="is-num">
                        <Change value={year} />
                      </td>
                      <td className="is-num is-wide">
                        {unit ? formatHousingMoney(unit.value) : "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </>
      ) : (
        <PageNote>
          Capital price data is temporarily unavailable; this page will retry automatically rather
          than cache an empty result.
        </PageNote>
      )}

      <Sources>
        Source: Australian Bureau of Statistics (ABS), quarterly medians of established-house and
        attached-dwelling transfers. Licensed under{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Recent observations
        can be preliminary and revised.
      </Sources>
    </main>
  );
}
