import type { ReactNode } from "react";
import type { IndustryStats } from "~/app/actions/industry/getIndustryData";
import type { PulseBattlegroundItem } from "~/app/pulse/pulse-view";
import { fixed } from "../format";
import { Delta, SectorIcon, TextLink } from "../primitives";
import { AlertLink } from "./alert-link";
import { SecurityCell } from "./security-cell";

export interface Mover {
  productCode: string;
  name: string;
  latestShortPosition: number;
}

/** Sets off when the short interest passes the next whole percent. */
const above = (code: string, pct: number) =>
  `/alerts?stock=${encodeURIComponent(code)}&condition=short-interest-above&threshold=${Math.max(1, Math.ceil(pct + 1))}`;
export const rises = (code: string) =>
  `/alerts?stock=${encodeURIComponent(code)}&condition=short-interest-rises&threshold=1`;

/** One of the three lists of movers: a stock, where it is now, and one figure more. */
export function MoverTable<M extends Mover>({
  movers,
  column,
  figure,
  alert,
}: {
  movers: readonly M[];
  column: string;
  figure: (mover: M) => ReactNode;
  alert: "rises" | "above";
}) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table sh-table--compact">
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col" className="is-num">
              Short
            </th>
            <th scope="col" className="is-num">
              {column}
            </th>
            <th scope="col">
              <span className="sh-visually-hidden">Alert</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {movers.map((mover) => {
            const code = mover.productCode;
            return (
              <tr key={code}>
                <th scope="row">
                  <SecurityCell code={code} name={mover.name} />
                </th>
                <td className="is-num">{fixed(mover.latestShortPosition, 2)}%</td>
                <td className="is-num">{figure(mover)}</td>
                <td className="is-num">
                  <AlertLink
                    href={alert === "rises" ? rises(code) : above(code, mover.latestShortPosition)}
                    label={`Set alert for ${code}`}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Crowded shorts that would take days of trading to close. */
export function CrowdedTable({ rows }: { rows: PulseBattlegroundItem[] }) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table sh-table--compact">
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col" className="is-num">
              Short
            </th>
            <th scope="col" className="is-num">
              4 weeks
            </th>
            <th scope="col" className="is-num is-wide">
              Days to cover
            </th>
            <th scope="col">
              <span className="sh-visually-hidden">Alert</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.code}>
              <th scope="row">
                <SecurityCell code={row.code} name={row.name} tab="short-interest" />
              </th>
              <td className="is-num">{fixed(row.shortPct, 2)}%</td>
              <td className="is-num">
                <Delta value={row.shortPctChange4w} />
                {row.daysToCover > 0 && (
                  <span className="sh-mk-under sh-mk-narrow">
                    {fixed(row.daysToCover, 1)} days to cover
                  </span>
                )}
              </td>
              <td className="is-num is-wide">
                {row.daysToCover > 0 ? fixed(row.daysToCover, 1) : "–"}
              </td>
              <td className="is-num">
                <AlertLink href={above(row.code, row.shortPct)} label={`Set alert for ${row.code}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The industries with the highest average. */
export function PulseIndustries({ industries }: { industries: IndustryStats[] }) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table sh-table--compact">
        <thead>
          <tr>
            <th scope="col">Industry</th>
            <th scope="col" className="is-num">
              Average
            </th>
            <th scope="col">
              <span className="sh-visually-hidden">Alert</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {industries.map((industry) => (
            <tr key={industry.slug}>
              <th scope="row">
                <span className="sh-iconcell">
                  <SectorIcon industry={industry.name} size={28} />
                  <span>
                    <TextLink href={`/industry/${industry.slug}`}>{industry.name}</TextLink>
                    <span className="sh-mk-under">
                      {industry.stockCount} shorted stocks
                      {industry.topStock &&
                        `, ${industry.topStock.code} most at ${fixed(industry.topStock.shortPercent, 1)}%`}
                    </span>
                  </span>
                </span>
              </th>
              <td className="is-num">{fixed(industry.avgShortPercent, 2)}%</td>
              <td className="is-num">
                <AlertLink
                  href={`/alerts?industry=${encodeURIComponent(industry.slug)}&condition=new-top-ten-entry`}
                  label={`Set alert for new top ten shorts in ${industry.name}`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
