import Link from "next/link";
import type {
  AgencyPriceStats,
  StatePriceDropSummary,
  SuburbPriceDrop,
} from "~/gen/shorts/v1alpha1/housing_pb";
import { crawlSuburb } from "~/@/lib/housing/crawl-names";
import {
  describeReading,
  fmtDate,
  fmtPercent,
  indexTrend,
  readingCaption,
  type DropIndexPointView,
} from "~/@/lib/housing/drop-index-reading";
import { stateCoverage } from "~/@/lib/housing/drops-freshness";
import { fmtPriceShort } from "~/@/lib/housing/price-scale";
import { STATE_NAMES, stateSlug } from "~/@/lib/housing/states";
import { plainTitle } from "~/@/lib/uplift/places";
import { cx } from "../format";
import { AnswerCard } from "../page/tool";
import { FigureStrip } from "../figure-strip";
import { Delta, Section } from "../primitives";

/** The boards of /price-drops: the current page's figures and rules, in the new look. */

const none = <span className="sh-muted">–</span>;
const money = (value: number) => (value > 0 ? fmtPriceShort(value) : none);
/** A cut, given as a share of the asking price. */
const Cut = ({ share, decimals = 1 }: { share: number; decimals?: number }) =>
  share > 0 ? <Delta value={-share * 100} unit="%" decimals={decimals} of="price" /> : none;

/** The median price of homes seen as sold, and how many there were. */
const Sold = ({ median, count }: { median: number; count: number }) => (
  <>
    {money(median)}
    {count > 0 && <span className="sh-muted"> ({count})</span>}
  </>
);

interface IndexProps {
  points: DropIndexPointView[];
  trackingSince: string;
  dataThroughIso?: string;
}

/** The share of homes cut, averaged over suburbs, and which way it has moved. */
export function DiscountIndex({ points, trackingSince, dataThroughIso }: IndexProps) {
  const reading = describeReading(points, dataThroughIso);
  if (!reading) return null;
  const { latest } = reading;
  const trend = indexTrend(
    points.filter((point) => !point.isGap),
    latest,
    trackingSince,
  );
  const tone =
    trend.hasEnoughHistoryForDirection && trend.direction !== "flat"
      ? trend.direction === "rising"
        ? "sh-pl-bad"
        : "sh-pl-good"
      : undefined;
  const words = plainTitle(trend.label);
  return (
    <div className="sh-pl-index">
      <AnswerCard
        label="Discounting index"
        value={fmtPercent(latest.dropRate)}
        items={[
          { label: "Suburbs in the index", value: latest.panelSuburbs.toLocaleString("en-AU") },
          { label: "Tracking since", value: fmtDate(trackingSince || trend.earliest.snapshotDate) },
        ]}
      >
        <b className={tone}>
          {words.charAt(0).toUpperCase()}
          {words.slice(1)}.
        </b>{" "}
        <span
          className={cx("sh-pl-dated", (reading.gapsSince ?? reading.dataTo) && "is-old")}
          data-testid="drop-index-reading-date"
        >
          {plainTitle(readingCaption(reading))}.
        </span>
      </AnswerCard>
      <p className="sh-pl-foot">
        The index averages each suburb&apos;s share of homes cut in the trailing 30 days, so a small
        suburb counts as much as a large one; the &ldquo;share of listings cut&rdquo; figure below
        pools every listing instead, which is why the two figures differ.
      </p>
    </div>
  );
}

/** How many addresses cut their asking price, how deep, and what it adds up to. */
export function NationalFigures({ national }: { national: StatePriceDropSummary }) {
  // Below the coverage rule, the pooled share mostly measures which suburbs the crawl reached.
  const { ranked } = stateCoverage(national);
  const swept = `${national.suburbsSwept14d} of ${national.catalogSuburbs} tracked suburbs swept in 14 days`;
  return (
    <FigureStrip
      label="National asking-price cuts"
      items={[
        {
          label: "Addresses cut (30d)",
          value: national.droppedCount.toLocaleString("en-AU"),
          sub: `of ${national.totalActiveListings.toLocaleString("en-AU")} listings seen in the last 14 days`,
        },
        {
          label: "Median cut",
          value: national.medianDropPct > 0 ? `−${fmtPercent(national.medianDropPct)}` : "–",
          sub: `average −${fmtPercent(national.avgDropPct)}, deepest −${Math.round(national.maxDropPct * 100)}%`,
        },
        {
          label: "Value cut from asks",
          value: national.droppedValue > 0 ? fmtPriceShort(national.droppedValue) : "–",
          sub: "summed reductions across cut addresses",
        },
        {
          label: "Share of listings cut",
          value: ranked && national.droppedShare > 0 ? fmtPercent(national.droppedShare) : "–",
          sub: !ranked
            ? `Withheld: only ${swept}`
            : national.catalogSuburbs > 0
              ? swept
              : `${national.suburbsTracked} tracked suburbs`,
        },
      ]}
    />
  );
}

/** States with enough of their suburbs seen are ranked; the rest follow, with what was seen. */
export function StateCuts({ states }: { states: readonly StatePriceDropSummary[] }) {
  if (states.length === 0) return null;
  const isRanked = (state: StatePriceDropSummary) => stateCoverage(state).ranked;
  const ranked = states.filter(isRanked);
  const rows = [...ranked, ...states.filter((state) => !isRanked(state))];
  const top = Math.max(...ranked.map(({ droppedShare }) => droppedShare), 0.0001);
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption className="sh-visually-hidden">Asking-price cuts by state</caption>
        <thead>
          <tr>
            <th scope="col">State</th>
            <th scope="col">Share of listings cut (30d)</th>
            <th scope="col" className="is-num">
              Cuts
            </th>
            <th scope="col" className="is-num">
              Median cut
            </th>
            <th scope="col" className="is-num is-wide">
              Value cut
            </th>
            <th scope="col" className="is-num is-wide">
              Median asking
            </th>
            <th scope="col" className="is-num is-wide">
              Median sold*
            </th>
            <th scope="col" className="is-num is-wide">
              Tracked
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((state) => (
            <tr key={state.stateCode} data-ranked={isRanked(state) ? "true" : "false"}>
              <th scope="row">
                <Link href={`/housing/${stateSlug(state.stateCode)}`} prefetch={false}>
                  {STATE_NAMES[state.stateCode] ?? state.stateCode}
                </Link>
              </th>
              <td>
                {isRanked(state) ? (
                  <span className="sh-pl-share">
                    <span aria-hidden>
                      <i
                        style={{
                          width:
                            state.droppedShare > 0
                              ? `${Math.max((state.droppedShare / top) * 100, 2)}%`
                              : 0,
                        }}
                      />
                    </span>
                    <span className="sh-num">{fmtPercent(state.droppedShare)}</span>
                  </span>
                ) : (
                  <span className="sh-pl-under">
                    Not ranked: {state.suburbsSwept14d} of {state.catalogSuburbs} suburbs swept in
                    14 days
                  </span>
                )}
              </td>
              <td className="is-num">{state.droppedCount}</td>
              <td className="is-num">
                <Cut share={state.medianDropPct} />
              </td>
              <td className="is-num is-wide">{money(state.droppedValue)}</td>
              <td className="is-num is-wide">{money(state.medianAsking)}</td>
              <td className="is-num is-wide">
                <Sold median={state.medianSold} count={state.soldCount} />
              </td>
              <td className="is-num is-wide">
                {state.totalActiveListings.toLocaleString("en-AU")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Suburbs by the number of listings cut. */
export function SuburbCuts({ suburbs }: { suburbs: readonly SuburbPriceDrop[] }) {
  const rows = suburbs.filter(({ droppedListingCount }) => droppedListingCount > 0);
  if (rows.length === 0) return null;
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption className="sh-visually-hidden">Suburbs by listings with a price cut</caption>
        <thead>
          <tr>
            <th scope="col" className="is-num is-wide">
              Rank
            </th>
            <th scope="col">Suburb</th>
            <th scope="col" className="is-num">
              Cuts (30d)
            </th>
            <th scope="col" className="is-num">
              Share cut
            </th>
            <th scope="col" className="is-num">
              Median cut
            </th>
            <th scope="col" className="is-num is-wide">
              Biggest cut
            </th>
            <th scope="col" className="is-num is-wide">
              Median asking
            </th>
            <th scope="col" className="is-num is-wide">
              Median sold*
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const { name, href } = crawlSuburb(row);
            return (
              <tr key={row.regionCode}>
                <td className="is-num is-wide">{index + 1}</td>
                <th scope="row">
                  {href ? (
                    <Link href={href} prefetch={false}>
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                  <span className="sh-pl-code">{row.stateCode}</span>
                </th>
                <td className="is-num">{row.droppedListingCount}</td>
                <td className="is-num">
                  {row.droppedShare > 0 ? fmtPercent(row.droppedShare) : none}
                </td>
                <td className="is-num">
                  <Cut share={row.medianDropPct} />
                </td>
                <td className="is-num is-wide">
                  <Cut share={row.maxDropPct} decimals={0} />
                </td>
                <td className="is-num is-wide">{money(row.medianAsking)}</td>
                <td className="is-num is-wide">
                  <Sold median={row.medianSold} count={row.soldCount} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Two counts of what sellers do when a price does not work. */
export function Capitulation({ points, dataThroughIso }: Omit<IndexProps, "trackingSince">) {
  const reading = describeReading(points, dataThroughIso);
  if (!reading) return null;
  const { latest } = reading;
  return (
    <Section
      id="capitulation"
      title="Vendors pulling and re-cutting"
      sub={
        <span
          className={cx("sh-pl-dated", (reading.gapsSince ?? reading.dataTo) && "is-old")}
          data-testid="capitulation-reading-date"
        >
          {plainTitle(readingCaption(reading))}.
        </span>
      }
    >
      <FigureStrip
        label="Capitulation"
        items={[
          {
            label: "Withdrawn then relisted (30d)",
            value: latest.withdrawnThenRelisted.toLocaleString("en-AU"),
          },
          {
            label: "Left the market (30d)",
            value: latest.delistedCount.toLocaleString("en-AU"),
          },
        ]}
      />
      <p className="sh-pl-foot">
        Counted from listings we observed, so these are far less sensitive to crawl coverage than
        the index above. &ldquo;Left the market&rdquo; counts listings that disappeared from the
        portals, whether sold or withdrawn: the portals rarely say which. &ldquo;Withdrawn then
        relisted&rdquo; requires more than a 7-day gap between the two events, to exclude same-week
        crawl re-sweep noise.
      </p>
    </Section>
  );
}

const PORTAL: Record<string, string> = { rea: "realestate.com.au", domain: "Domain" };

/** Agencies by the number of their listings cut. */
export function AgencyCuts({ agencies }: { agencies: readonly AgencyPriceStats[] }) {
  const rows = agencies.filter(({ agencyName }) => agencyName);
  if (rows.length === 0) return null;
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption className="sh-visually-hidden">Agencies by listings with a price cut</caption>
        <thead>
          <tr>
            <th scope="col" className="is-num is-wide">
              Rank
            </th>
            <th scope="col">Agency</th>
            <th scope="col" className="is-num">
              Cuts
            </th>
            <th scope="col" className="is-num">
              Average cut
            </th>
            <th scope="col" className="is-num is-wide">
              Value cut
            </th>
            <th scope="col" className="is-num is-wide">
              Active listings
            </th>
            <th scope="col" className="is-num is-wide">
              Median ask
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((agency, index) => (
            <tr key={`${agency.source}-${agency.agencyId}-${agency.stateCode}`}>
              <td className="is-num is-wide">{index + 1}</td>
              <th scope="row">
                {agency.agencyName}
                <span className="sh-pl-code">{agency.stateCode}</span>
                <span className="sh-pl-under">
                  {PORTAL[agency.source] ?? agency.source}
                  {agency.suburbsCovered > 1 && `, ${agency.suburbsCovered} suburbs`}
                </span>
                {agency.agentNames.length > 0 && (
                  <span className="sh-pl-under">
                    Agents: {agency.agentNames.slice(0, 4).join(", ")}
                    {agency.agentNames.length > 4 && "…"}
                  </span>
                )}
              </th>
              <td className="is-num">{agency.droppedCount}</td>
              <td className="is-num">
                <Cut share={agency.avgDropPct} />
              </td>
              <td className="is-num is-wide">{money(agency.totalDropValue)}</td>
              <td className="is-num is-wide">{agency.activeListings}</td>
              <td className="is-num is-wide">{money(agency.medianAsking)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
