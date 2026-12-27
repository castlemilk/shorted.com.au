import "~/styles/uplift/places.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { leaderValue, loadRanking } from "~/app/housing/rankings/[slug]/load-ranking";
import { generateMetadata as current } from "~/app/housing/rankings/[slug]/page";
import { formatHousingMoney } from "~/@/components/housing/housing-ranking-table";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Change, LinkGroups, PageNote } from "~/@/components/uplift/places/parts";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { Section } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import type { RankedSuburb } from "~/@/lib/housing-rankings/rank";
import { HOUSING_RANKINGS, getHousingRanking } from "~/@/lib/housing-rankings/registry";
import { STATE_NAMES, suburbHref } from "~/@/lib/housing/states";
import { rankingTitle } from "~/@/lib/uplift/places";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/housing/rankings/[slug]` in the uplift. The current one is app/housing/rankings/[slug]/page.tsx. */

type Params = Parameters<typeof current>[0];

export async function generateMetadata(props: Params) {
  return withShareImage(await current(props), {
    alt: "Australian Suburb House Price Ranking — Shorted.com.au",
  });
}

export const revalidate = 86400;
export const maxDuration = 60;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

const money = (value: number) => (value > 0 ? formatHousingMoney(value) : "–");

export default async function HousingRankingPage({ params }: Params) {
  const { slug } = await params;
  const ranking = getHousingRanking(slug);
  if (!ranking) notFound();
  const { data, rankedRows, visibleRows, stateName, statePath, asOf, sameMetricOtherStates } =
    await loadRanking(ranking);
  const title = rankingTitle(ranking.h1);
  const affordability = ranking.metric === "affordability";

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Housing", url: `${siteConfig.url}/housing` },
          { name: "Rankings", url: `${siteConfig.url}/housing/rankings` },
          { name: ranking.h1, url: `${siteConfig.url}/housing/rankings/${ranking.slug}` },
        ]}
      />
      {visibleRows.length > 0 && (
        <ItemListStructuredData
          name={ranking.h1}
          description={ranking.description}
          itemType="Place"
          items={visibleRows.slice(0, 15).map((row) => ({
            name: row.salName,
            url: `${siteConfig.url}${suburbHref(row.stateCode, row)}`,
            description: `${formatHousingMoney(row.latestMedianPrice)} median house price; ${row.yoyPct.toFixed(1)}% year-on-year change`,
          }))}
        />
      )}

      <PageHead
        crumbs={[
          { label: "Housing", href: "/housing" },
          { label: "Rankings", href: "/housing/rankings" },
          { label: title },
        ]}
        kicker="Housing rankings"
        title={title}
        lead={
          <>
            {ranking.dek}
            {asOf && rankedRows.length > 0 && (
              <>
                {" "}
                {rankedRows.length.toLocaleString("en-AU")} eligible suburbs, latest price period{" "}
                <time dateTime={data!.asOfDate}>{asOf}</time>. Valuer-General and ABS data.
              </>
            )}
          </>
        }
      />

      {rankedRows.length > 0 ? (
        <>
          <FigureStrip
            label={`${title}: top three`}
            items={rankedRows.slice(0, 3).map((row, index) => ({
              label: `${index + 1}. ${row.salName}`,
              value: leaderValue(row, ranking),
              sub: affordability
                ? `${money(row.latestMedianPrice)} median, ${money(row.medianWeeklyHhdIncome)}/wk income`
                : `${row.postcode ? `${row.postcode}, ` : ""}${row.population.toLocaleString("en-AU")} residents`,
              href: suburbHref(row.stateCode, row),
            }))}
          />
          <Section
            id="ranked-suburbs"
            title="Ranked suburbs"
            sub="Population of 200 or more, and a positive price."
          >
            <RankingTable rows={visibleRows} caption={title} affordability={affordability} />
            {rankedRows.length > visibleRows.length && (
              <p className="sh-pl-count">
                Showing the top {visibleRows.length} of {rankedRows.length.toLocaleString("en-AU")}{" "}
                eligible suburbs.
              </p>
            )}
          </Section>
        </>
      ) : (
        <PageNote>
          Housing ranking data is temporarily unavailable; this page will retry automatically rather
          than cache an empty result.
        </PageNote>
      )}

      <Section id="about" title="About this ranking">
        <p className="sh-pl-prose">{ranking.blurb}</p>
      </Section>

      <Section id="related" title="More rankings">
        <LinkGroups
          groups={[
            {
              title: `More ${stateName} rankings`,
              links: ranking.related.flatMap((relatedSlug) => {
                const related = HOUSING_RANKINGS[relatedSlug];
                return related
                  ? [{ href: `/housing/rankings/${relatedSlug}`, label: rankingTitle(related.h1) }]
                  : [];
              }),
            },
            {
              title: "Compare other states",
              links: sameMetricOtherStates.map((candidate) => ({
                href: `/housing/rankings/${candidate.slug}`,
                label: STATE_NAMES[candidate.stateCode],
              })),
            },
            {
              title: "Around this page",
              links: [
                { href: statePath, label: `All ${stateName} suburbs` },
                { href: "/housing/rankings", label: "All housing rankings" },
                { href: "/price-drops", label: "Property price drops" },
              ],
            },
          ]}
        />
      </Section>
    </main>
  );
}

function RankingTable({
  rows,
  caption,
  affordability,
}: {
  rows: readonly RankedSuburb[];
  caption: string;
  affordability: boolean;
}) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption className="sh-visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="is-num">
              Rank
            </th>
            <th scope="col">Suburb</th>
            <th scope="col" className="is-num">
              Median price
            </th>
            {affordability && (
              <th scope="col" className="is-num">
                Price / income
              </th>
            )}
            <th scope="col" className="is-num">
              Year
            </th>
            <th scope="col" className="is-num is-wide">
              Population
            </th>
            <th scope="col" className="is-num is-wide">
              Income a week
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.salCode}>
              <td className="is-num">{index + 1}</td>
              <th scope="row">
                <Link href={suburbHref(row.stateCode, row)} prefetch={false}>
                  {row.salName}
                </Link>
                <span className="sh-pl-code">{row.postcode}</span>
              </th>
              <td className="is-num">{money(row.latestMedianPrice)}</td>
              {affordability && <td className="is-num">{row.affordabilityRatio?.toFixed(1)}×</td>}
              <td className="is-num">
                <Change value={row.yoyPct} />
              </td>
              <td className="is-num is-wide">
                {Math.round(row.population).toLocaleString("en-AU")}
              </td>
              <td className="is-num is-wide">{money(row.medianWeeklyHhdIncome)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
