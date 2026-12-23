"use client";

import { useMemo, useState } from "react";
import type {
  HeatmapAxis,
  HeatmapCell,
  HeatmapParty,
} from "~/@/components/politicians/register-heatmap";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { legendBands, stepFor } from "~/@/lib/politics/analytics-palette";
import { PARTY_LABEL } from "~/@/lib/politics/party-palette";
import { RangePicker } from "../range-picker";

const SHAPES = [
  { value: "map", label: "Heatmap" },
  { value: "table", label: "Table" },
] as const;

const partyName = (party: string) => (party ? (PARTY_LABEL[party] ?? party) : "Not recorded");

/**
 * How many members of each party declare an interest in each industry: the current heatmap
 * (register-heatmap.tsx), its steps in one blue. One hue from pale to deep, never red or green,
 * because there is no good or bad end; a cell nobody is in has no ink at all.
 */
export function PartyIndustry({
  cells: allCells,
  industries: allIndustries,
  parties,
  industriesOmitted,
}: {
  cells: HeatmapCell[];
  industries: HeatmapAxis[];
  parties: HeatmapParty[];
  industriesOmitted: number;
}) {
  const [shape, setShape] = useState<"map" | "table">("map");
  const [on, setOn] = useState<HeatmapCell | null>(null);
  // Funds and trusts the ASX has not classified are in no industry.
  const cells = useMemo(() => allCells.filter(({ industry }) => industryLabel(industry)), [allCells]);
  const industries = allIndustries.filter(({ industry }) => industryLabel(industry));
  const found = useMemo(() => new Map(cells.map((cell) => [`${cell.partyAb}|${cell.industry}`, cell])), [cells]);
  const max = cells.reduce((most, { people }) => Math.max(most, people), 0);

  if (industries.length === 0 || parties.length === 0) {
    return <p className="sh-people-note">No declared company interests are available to summarise.</p>;
  }
  const map = shape === "map";

  return (
    <div className="sh-people-heat">
      <div className="sh-tool-bar">
        <p className="sh-people-key">
          Members declaring
          {legendBands(max).map(({ label }, step) => (
            <span key={step}>
              <i data-step={step} aria-hidden />
              <span className="sh-num">{label}</span>
            </span>
          ))}
        </p>
        <RangePicker label="Show as" options={SHAPES} value={shape} onChange={setShape} />
      </div>
      <div className="sh-table-wrap">
        <table className={map ? "sh-table sh-people-heatmap" : "sh-table sh-table--compact"}>
          <caption className="sh-visually-hidden">
            Number of parliamentarians of each party declaring an interest in a company in each industry.
          </caption>
          <thead>
            <tr>
              <th scope="col">Industry</th>
              {parties.map((party) => (
                <th key={party.partyAb || "none"} scope="col" className="is-num">
                  {partyName(party.partyAb)}
                  <span className="sh-people-total">{party.people}</span>
                </th>
              ))}
              {!map && (
                <th scope="col" className="is-num">
                  Companies
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {industries.map((row) => (
              <tr key={row.industry}>
                <th scope="row">{row.industry}</th>
                {parties.map(({ partyAb }) => {
                  const cell = found.get(`${partyAb}|${row.industry}`);
                  const people = cell?.people ?? 0;
                  return map ? (
                    <td
                      key={partyAb || "none"}
                      onPointerEnter={() =>
                        setOn(cell ?? { partyAb, industry: row.industry, people: 0, companies: 0 })
                      }
                      onPointerLeave={() => setOn(null)}
                    >
                      <span data-step={stepFor(people, max)}>
                        {people > 0 ? people : <span className="sh-visually-hidden">0</span>}
                      </span>
                    </td>
                  ) : (
                    <td key={partyAb || "none"} className="is-num">
                      {cell?.people ?? "–"}
                    </td>
                  );
                })}
                {!map && <td className="is-num">{row.companies}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {map && (
        <p className="sh-people-note sh-people-reading" aria-live="off">
          {on ? (
            <>
              <strong>{partyName(on.partyAb)}</strong>, {on.industry}:{" "}
              {on.people === 0
                ? "no declared interests"
                : `${on.people} ${on.people === 1 ? "member declares" : "members declare"} an interest in ${on.companies} ${on.companies === 1 ? "company" : "different companies"}`}
            </>
          ) : (
            <>
              Hover a cell. Counts are of PEOPLE — a member declaring four banks is one member. The registers record
              what is held, never how much.
            </>
          )}
        </p>
      )}
      {industriesOmitted > 0 && (
        <p className="sh-people-note">
          Showing the {industries.length} most-declared industries. {industriesOmitted} further{" "}
          {industriesOmitted === 1 ? "industry is" : "industries are"} declared but not shown.
        </p>
      )}
    </div>
  );
}
