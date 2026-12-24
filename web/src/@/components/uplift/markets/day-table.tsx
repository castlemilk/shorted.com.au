import { dayMoves, type DayRow } from "~/@/lib/uplift/markets";
import { fixed, shortDate } from "../format";
import { Delta, NotComparable, Section } from "../primitives";
import { SecurityCell } from "./security-cell";

/** The securities of one day's report, most shorted first. */
export function DayTable({ rows, date, before }: { rows: DayRow[]; date: string; before?: string }) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>
          Short positions as a percentage of the product on issue, ASIC report for{" "}
          {shortDate(date, true)}.
          {before && ` Change is since the report for ${shortDate(before, true)}.`}
        </caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Security</th>
            <th scope="col" className="is-wide">
              Industry
            </th>
            <th scope="col" className="is-num">
              Short
            </th>
            {before && (
              <th scope="col" className="is-num">
                Change
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.code}>
              <td className="sh-rank sh-num">{row.rank}</td>
              <th scope="row">
                <SecurityCell code={row.code} name={row.name} />
                {row.type && <span className="sh-mk-under sh-mk-under--in">Instrument type: {row.type}</span>}
              </th>
              <td className="is-wide">{row.industry ?? "–"}</td>
              <td className="is-num">{fixed(row.pct, 2)}%</td>
              {before && (
                <td className="is-num">
                  {row.change === null ? (
                    <NotComparable note={row.note ?? "No comparable figure"} />
                  ) : (
                    <Delta value={row.change} />
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What moved most in the list since the report before. */
export function DayMoves({ rows, before }: { rows: DayRow[]; before: string }) {
  const { rose, fell } = dayMoves(rows);
  if (rose.length === 0 && fell.length === 0) return null;
  return (
    <div className="sh-cols">
      {(
        [
          ["rose", "Rose most", rose, "No position in the list rose."],
          ["fell", "Fell most", fell, "No position in the list fell."],
        ] as const
      ).map(([id, title, moves, none]) => (
        <Section
          key={id}
          id={`day-${id}`}
          title={title}
          sub={`Of the ${rows.length} listed, since ${shortDate(before, true)}.`}
        >
          <div className="sh-table-wrap">
            {moves.length === 0 ? (
              <p className="sh-table-none">{none}</p>
            ) : (
              <table className="sh-table sh-table--compact">
                <thead>
                  <tr>
                    <th scope="col">Security</th>
                    <th scope="col" className="is-num">
                      Short
                    </th>
                    <th scope="col" className="is-num">
                      Change
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {moves.map((row) => (
                    <tr key={row.code}>
                      <th scope="row">
                        <SecurityCell code={row.code} name={row.name} />
                      </th>
                      <td className="is-num">{fixed(row.pct, 2)}%</td>
                      <td className="is-num">
                        <Delta value={row.change!} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Section>
      ))}
    </div>
  );
}
