import type { ReactNode } from "react";
import { fmtCap, fmtInt } from "~/app/compare/[pair]/pair-view";
import { TextLink } from "../primitives";

export interface PairSide {
  code: string;
  pct: number;
  positions: number;
  industry: string;
  daysToCover?: number;
  marketCap?: number;
  close?: number;
}

/** Every figure the two are compared on. A row neither has is left out. */
export function PairFigures({ sides, asOf }: { sides: [PairSide, PairSide]; asOf: string | null }) {
  const row = (
    label: string,
    of: (side: PairSide) => number | undefined,
    text: (value: number) => ReactNode,
    always = false,
  ) => {
    const values = sides.map((side) => {
      const value = of(side) ?? 0;
      return value > 0 ? value : null;
    });
    if (!always && values.every((value) => value === null)) return null;
    const highest = Math.max(...values.map((value) => value ?? 0));
    const tie = values[0] === values[1];
    return (
      <tr key={label}>
        <th scope="row">{label}</th>
        {values.map((value, index) => (
          <td key={sides[index]!.code} className="is-num">
            {value === null ? "–" : value === highest && !tie ? <b>{text(value)}</b> : text(value)}
          </td>
        ))}
      </tr>
    );
  };
  return (
    <div className="sh-table-wrap">
      <table className="sh-table sh-mk-figures">
        <caption>
          {asOf ? `ASIC report for ${asOf}. ` : ""}The higher figure is in bold.
        </caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            {sides.map(({ code }) => (
              <th key={code} scope="col" className="is-num">
                <TextLink href={`/shorts/${code}`}>{code}</TextLink>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {row("Short interest", ({ pct }) => pct, (value) => `${value.toFixed(2)}%`, true)}
          {row("Reported positions, shares", ({ positions }) => positions, fmtInt, true)}
          {row("Days to cover", ({ daysToCover }) => daysToCover, (value) => value.toFixed(1))}
          {row("Market cap", ({ marketCap }) => marketCap, fmtCap)}
          {row("Last close", ({ close }) => close, (value) => `A$${value.toFixed(2)}`)}
          <tr>
            <th scope="row">Industry</th>
            {sides.map(({ code, industry }) => (
              <td key={code} className="sh-mk-right">
                {industry === "" ? "–" : industry}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
