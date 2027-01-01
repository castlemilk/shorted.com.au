import "~/styles/uplift/markets.css";
import "~/styles/uplift/tools2.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { getAvailableDates } from "~/app/actions/market/getMarketByDate";
import { metadata as current } from "~/app/battlegrounds/page";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { shortDate } from "~/@/components/uplift/format";
import { ShortsPriceScatter } from "~/@/components/uplift/markets/shorts-price-scatter";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { Battlegrounds } from "~/@/components/uplift/stocks/battlegrounds";
import { siteConfig } from "~/@/config/site";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/battlegrounds` in the uplift. The current one is app/battlegrounds/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Short Battlegrounds" });

// As app/battlegrounds/page.tsx.
export const revalidate = 21600;

const URL = `${siteConfig.url}/battlegrounds`;

export default async function BattlegroundsPage() {
  const [initial, asicDate] = await Promise.all([
    getBattlegrounds(BattlegroundView.SQUEEZE, 25, 0),
    getAvailableDates(1).then(
      (response) => response.dates[0],
      () => undefined,
    ),
  ]);
  const rows = initial ? toBattlegroundRows(initial.stocks) : undefined;
  if (!rows?.length) await bailOnEmptyRender();

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "ASX Short Squeeze Candidates", url: URL },
        ]}
      />
      <ItemListStructuredData
        name="Top ASX Short Squeeze Candidates"
        description="ASX stocks ranked by short squeeze score — days-to-cover, short interest, price momentum, and short-position crowding — computed daily from official ASIC short position data."
        items={(rows ?? []).slice(0, 10).map((row) => ({
          name: `${row.stockCode} - ${row.companyName}`,
          url: `${siteConfig.url}/shorts/${row.stockCode}`,
          description: `${row.stockCode} squeeze score ${row.squeezeScore.toFixed(1)}/100 — short interest ${row.shortPct.toFixed(1)}% of issued capital${row.daysToCover > 0 ? `, ${row.daysToCover.toFixed(1)} days to cover` : ""}`,
        }))}
      />
      <DatasetStructuredData
        datasetInfo={{
          name: "ASX Short Squeeze Candidates — Battlegrounds Squeeze Radar",
          description:
            "Daily 0-100 squeeze scores for ASX stocks, combining days-to-cover, short interest, price momentum, and short-position crowding from official ASIC short position reports.",
          url: URL,
          dateModified: asicDate,
        }}
      />

      <PageHead
        kicker="Battlegrounds"
        title="ASX short squeeze candidates"
        lead={
          <>
            Heavily shorted stocks whose short sellers could be forced to buy back, scored every day from
            ASIC’s reports.
            {asicDate && (
              <>
                {" "}
                Positions as of <time dateTime={asicDate}>{shortDate(asicDate, true)}</time>.
              </>
            )}{" "}
            <a className="sh-lnk" href="#methodology">
              How the score works
            </a>
          </>
        }
        actions={
          <ButtonLink href="/squeeze-radar" icon="squeeze">
            Squeeze radar
          </ButtonLink>
        }
      />

      <Battlegrounds initialRows={rows} initialTotal={initial?.totalCount} />

      {rows && rows.length > 0 && (
        <ShortsPriceScatter
          items={rows.map((row) => ({
            code: row.stockCode,
            name: row.companyName || row.stockCode,
            x: row.shortPctChange4w,
            y: row.priceChange1m,
            size: row.shortPct,
          }))}
          foot={`The ${rows.length} stocks at the top of the squeeze radar. Source: ASIC short position reports${asicDate ? `, ${shortDate(asicDate, true)}` : ""}, and ASX prices.`}
        />
      )}

      {/* Keep in step with the current page, whose text this is. */}
      <Section id="methodology" title="How squeeze scores are calculated">
        <div className="sh-prose">
          <p>
            Squeeze scores are recomputed daily from official ASIC short position reports, the same
            disclosures behind our <TextLink href="/top">top 100 most shorted ASX stocks</TextLink>{" "}
            rankings. The universe is ASX equities (ETFs and debt securities are excluded) with reported
            short interest of at least 1% of issued capital. Each stock receives a score from 0 to 100, a
            weighted blend of four inputs:
          </p>
        </div>
        <div className="sh-table-wrap">
          <table className="sh-table sh-t2-weights">
            <thead>
              <tr>
                <th scope="col">Input</th>
                <th scope="col" className="is-num">
                  Weight
                </th>
                <th scope="col" className="is-num">
                  Capped at
                </th>
                <th scope="col" className="is-wide">
                  What it measures
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">
                  Days to cover
                  <span className="sh-docs-how">{WHAT.cover}</span>
                </th>
                <td className="is-num">35%</td>
                <td className="is-num">10 days</td>
                <td className="is-wide">
                  {WHAT.cover} See <TextLink href="/glossary/days-to-cover">days to cover</TextLink> in the
                  glossary.
                </td>
              </tr>
              <tr>
                <th scope="row">
                  Short interest
                  <span className="sh-docs-how">{WHAT.short}</span>
                </th>
                <td className="is-num">30%</td>
                <td className="is-num">15%</td>
                <td className="is-wide">{WHAT.short}</td>
              </tr>
              <tr>
                <th scope="row">
                  Price momentum
                  <span className="sh-docs-how">{WHAT.price}</span>
                </th>
                <td className="is-num">20%</td>
                <td className="is-num">+20%</td>
                <td className="is-wide">{WHAT.price}</td>
              </tr>
              <tr>
                <th scope="row">
                  Crowding
                  <span className="sh-docs-how">{WHAT.crowding}</span>
                </th>
                <td className="is-num">15%</td>
                <td className="is-num">+3 pp</td>
                <td className="is-wide">{WHAT.crowding}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="sh-prose">
          <p>
            A high score does not predict a squeeze. It flags the preconditions for one: a large, crowded
            short position that would take days of normal volume to unwind, in a stock already moving
            against the shorts. For how those preconditions turn into forced buying, see{" "}
            <TextLink href="/learn/short-squeeze-mechanics">short squeeze mechanics</TextLink>.
          </p>
          <p>
            The battlegrounds (divergence) view uses the same inputs differently: it surfaces only the
            stocks where the price rose over the past month while short interest also grew over the past
            four weeks, ranked by the intensity of that divergence.
          </p>
          <p>
            <strong>A caveat on timing:</strong> ASIC publishes aggregate short positions with a T+4
            trading-day delay, so the short interest behind these scores reflects positions from four
            trading days ago while prices are more recent. A fast-moving squeeze can be partially covered
            before it shows up in the data. See also the{" "}
            <TextLink href="/disclaimer#report-corrections">corrections and disclaimer</TextLink>.
          </p>
        </div>
      </Section>
    </main>
  );
}

const WHAT = {
  cover:
    "Reported short shares divided by the 20-trading-day average daily volume: an estimate of how many days of normal trading short sellers would need to buy back their entire position.",
  short: "ASIC-reported short positions as a percentage of total shares on issue.",
  price:
    "The 1-month share price change. Only positive momentum contributes, since a rising price is what pressures short sellers.",
  crowding: "The 4-week change in short interest. Only increases contribute.",
};
