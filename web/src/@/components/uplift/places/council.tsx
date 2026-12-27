import Link from "next/link";
import type { CouncilPriceDrops, CouncilSuburb } from "~/gen/shorts/v1alpha1/housing_pb";
import { dropsFreshness, fmtDropsDate } from "~/@/lib/housing/drops-freshness";
import { fmtInt, fmtMonth, fmtShare, fmtSharePct } from "~/@/lib/housing/council-page";
import { fmtPriceShort } from "~/@/lib/housing/price-scale";
import { stateSlug, suburbHref, titleCaseName } from "~/@/lib/housing/states";
import { FigureStrip } from "../figure-strip";
import { Section, TextLink } from "../primitives";
import { StaleNotice } from "./parts";

const plural = (count: number) => (count === 1 ? "" : "s");

/** The suburbs a council holds most of, then the ones it shares, each with its own figures. */
export function MemberSuburbs({
  stateCode,
  suburbs,
  councilName,
}: {
  stateCode: string;
  suburbs: readonly CouncilSuburb[];
  councilName: string;
}) {
  if (suburbs.length === 0) return null;
  const shared = suburbs.filter(({ dominant }) => !dominant).length;
  const own = suburbs.length - shared;
  const hazards = suburbs.some(
    ({ floodSharePct, bushfireSharePct }) =>
      floodSharePct !== undefined || bushfireSharePct !== undefined,
  );
  return (
    <Section
      id="suburbs"
      title="Suburbs"
      sub={
        <>
          {fmtInt(own)} suburb{plural(own)} where {councilName} holds most residents
          {shared > 0 &&
            `, plus ${fmtInt(shared)} it shares with a neighbouring council (share of residents shown)`}
          . Population is Census 2021 for the whole suburb. A median here is the suburb’s own
          Valuer-General median. Suburbs without one are blank, never filled with the council
          figure.
        </>
      }
    >
      <div className="sh-table-wrap">
        <table className="sh-table sh-table--compact">
          <thead>
            <tr>
              <th scope="col">Suburb</th>
              <th scope="col" className="is-num">
                Median house (VG)
              </th>
              <th scope="col" className="is-num">
                Population
              </th>
              <th scope="col" className="is-num is-wide">
                In this council
              </th>
              {hazards && (
                <th scope="col" className="is-num is-wide">
                  Flood / bushfire
                </th>
              )}
              <th scope="col" className="is-num is-wide">
                IRSAD
              </th>
            </tr>
          </thead>
          <tbody>
            {suburbs.map((suburb) => {
              const share =
                suburb.dominant && suburb.share >= 0.995 ? "All" : fmtShare(suburb.share);
              return (
                <tr key={suburb.salCode}>
                  <th scope="row">
                    <Link href={suburbHref(stateCode, suburb)} prefetch={false}>
                      {titleCaseName(suburb.salName)}
                    </Link>
                    {suburb.postcode && <span className="sh-pl-code">{suburb.postcode}</span>}
                    {share !== "All" && (
                      <small className="sh-pl-phone">{share} in this council</small>
                    )}
                  </th>
                  <td className="is-num">
                    {suburb.vgMedian !== undefined && suburb.vgMedianPeriod && (
                      <>
                        {fmtPriceShort(suburb.vgMedian)}
                        <span className="sh-pl-code">{fmtMonth(suburb.vgMedianPeriod)}</span>
                      </>
                    )}
                  </td>
                  <td className="is-num">
                    {suburb.population > 0 ? fmtInt(suburb.population) : ""}
                  </td>
                  <td className="is-num is-wide">{share}</td>
                  {hazards && (
                    <td className="is-num is-wide">
                      {suburb.floodSharePct !== undefined ? fmtSharePct(suburb.floodSharePct) : "–"}{" "}
                      /{" "}
                      {suburb.bushfireSharePct !== undefined
                        ? fmtSharePct(suburb.bushfireSharePct)
                        : "–"}
                    </td>
                  )}
                  <td className="is-num is-wide">{suburb.seifaIrsadDecile ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** Asking-price cuts across the council, never fewer than the crawl may publish. */
export function CouncilCuts({
  stateCode,
  drops,
}: {
  stateCode: string;
  drops: CouncilPriceDrops | undefined;
}) {
  if (!drops) return null;
  const freshness = dropsFreshness(drops);
  const day = (iso: string | undefined) => (iso ? fmtDropsDate(new Date(iso)) : undefined);
  const asOf = day(freshness.asOfIso);
  const through = day(freshness.dataThroughIso);
  return (
    <Section
      id="price-drops"
      title="Asking-price cuts"
      sub={
        <>
          Cuts in the last 30 days to listings the Shorted crawl has seen in the last 14 days,
          across {fmtInt(drops.suburbsTracked)} suburb{plural(drops.suburbsTracked)} of this
          council. An aggregate only: published at 3 or more cut listings council-wide (cuts in
          every crawled suburb count), and a suburb is named only when it has 3 of its own.
          {asOf && ` Computed ${asOf}${through ? `; newest crawl observation ${through}` : ""}.`}
        </>
      }
    >
      <StaleNotice freshness={freshness} scope="in this section" testId="council-drops-stale" />
      <FigureStrip
        label="Asking-price cuts in this council"
        items={[
          {
            label: "Listings cut",
            value: fmtInt(drops.droppedListingCount),
            sub: `of ${fmtInt(drops.trackedListingCount)} tracked`,
          },
          {
            label: "Share cut",
            value: `${(drops.droppedShare * 100).toFixed(1)}%`,
            sub: "of tracked listings",
          },
          ...(drops.medianDropPct !== undefined
            ? [
                {
                  label: "Typical cut",
                  value: `${(drops.medianDropPct * 100).toFixed(1)}%`,
                  sub: "median over every cut listing",
                },
              ]
            : []),
        ]}
      />
      {(drops.suburbs?.length ?? 0) > 0 && (
        <p className="sh-muted">
          Most cuts:{" "}
          {drops.suburbs.slice(0, 6).map((suburb, index) => (
            <span key={suburb.salCode}>
              {index > 0 && ", "}
              <TextLink href={suburbHref(stateCode, suburb)}>
                {titleCaseName(suburb.salName)}
              </TextLink>{" "}
              ({fmtInt(suburb.droppedListingCount)})
            </span>
          ))}
          . <TextLink href={`/price-drops?state=${stateSlug(stateCode)}`}>All price drops</TextLink>
        </p>
      )}
    </Section>
  );
}
