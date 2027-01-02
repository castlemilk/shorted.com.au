"use client";

import { useMemo, useRef, useState, type RefObject } from "react";
import { inWords, type FlowBox } from "~/@/lib/uplift/flow-layout";
import {
  LEVELS,
  LEVEL_PERIODS,
  SIDES,
  drawLevels,
  levelName,
  levelOf,
  newcomers,
  pickLevel,
  rowsIn,
  type LevelPeriod,
  type LevelPicks,
  type LevelRow,
  type ShortLevels,
} from "~/@/lib/uplift/short-levels";
import { FlowCrumbs, FlowSwitch } from "../flow/flow-choices";
import { FlowStage, PAIR_BELOW, SIDE, SIDE_FROM, useRuler, useWidth } from "../flow/flow-stage";
import { cx, fixed, shortDate, signed } from "../format";
import { Button, Icon, TextLink } from "../primitives";

const LISTED = 9;
const companies = (count: number) => `${count} ${count === 1 ? "company" : "companies"}`;

/** The sentence over the chart: how many of the most heavily shorted are new there. */
function headline(data: ShortLevels, at: number): string {
  const top = data.rows.filter(({ now }) => levelOf(now) === LEVELS[0].id).length;
  const fresh = newcomers(data, at).length;
  const { ago } = LEVEL_PERIODS[at]!;
  if (top === 0) return "No company is 10% short or more";
  if (fresh === 0) return `${top === 1 ? "The one company" : `All ${top} companies`} above 10% ${top === 1 ? "was" : "were"} there ${ago}`;
  if (fresh * 2 === top) return `Half the companies above 10% weren’t there ${ago}`;
  return `${inWords(fresh)} of the ${top} above 10% ${fresh === 1 ? "wasn’t" : "weren’t"} there ${ago}`;
}

/**
 * The hundred most shorted companies, from the level each was at to the level it is at now. Any
 * level on either side can be chosen, and the companies that moved are listed beside it. With
 * nothing chosen the list is of those that are new at the heaviest level.
 */
export function LevelsFlow({ data }: { data: ShortLevels }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const table = useRef<HTMLDetailsElement>(null);
  const [period, setPeriod] = useState<LevelPeriod>("3m");
  const [picks, setPicks] = useState<LevelPicks>({});
  const ruler = useRuler(host);
  const width = useWidth(host);
  const at = LEVEL_PERIODS.findIndex(({ value }) => value === period);
  const pair = width < PAIR_BELOW;
  const beside = width >= SIDE_FROM;
  const drawing = useMemo(
    () => drawLevels(data, at, picks, { width: beside ? width - SIDE : width, ruler, pair }),
    [data, at, picks, beside, width, ruler, pair],
  );
  const chosen = SIDES.filter((side) => picks[side] !== undefined);
  const live = rowsIn(data, at, picks);
  const day = data.dates[at]!;
  const withYear = day.slice(0, 4) !== data.asOf.slice(0, 4);

  return (
    <section className="sh-section sh-flow-part" aria-labelledby="flow-title">
      <div className="sh-section-head">
        <div>
          <h2 id="flow-title">{headline(data, at)}</h2>
          <p className="sh-section-sub">
            Today’s {data.rows.length} most shorted, from the level each was at to the level it is at now. Pick a level on either side to see
            who moved.
          </p>
        </div>
        <FlowSwitch
          label="Since"
          options={LEVEL_PERIODS}
          value={period}
          onChange={(next) => {
            setPeriod(next);
            const then = LEVEL_PERIODS.findIndex(({ value }) => value === next);
            if (rowsIn(data, then, picks).length === 0) setPicks({});
          }}
        />
      </div>
      <div ref={setHost} className="sh-flow">
        <FlowCrumbs
          crumbs={chosen.map((side) => ({
            name: `${levelName(picks[side]!)} ${side === "then" ? "then" : "now"}`,
            letGo: () => setPicks({ ...picks, [side]: undefined }),
          }))}
          onClear={() => setPicks({})}
        />
        <div className={cx("sh-flow-body", beside && "is-beside")}>
          <div>
            <FlowStage
              drawing={drawing}
              titles={[shortDate(day, withYear), shortDate(data.asOf, withYear)]}
              pair={pair}
              look={() => "solid"}
              say={companies}
              isPicked={(box) => picks[SIDES[box.column]!] === box.id}
              onPick={(box: FlowBox) => setPicks(pickLevel(data, at, picks, SIDES[box.column]!, box.id))}
              onBack={chosen.length > 0 ? () => setPicks({ ...picks, [chosen.at(-1)!]: undefined }) : undefined}
            />
            <div className="sh-flow-foot">
              <div className="sh-flow-ramp">
                <span aria-hidden>
                  {[...LEVELS].reverse().map(({ id }) => (
                    <i key={id} data-kind={`level-${id}`} />
                  ))}
                </span>
                Lightly to heavily shorted
              </div>
              <p>
                Percent of shares on issue reported short to ASIC. {data.rows.some(({ then }) => then[at]!.pct === null) && "No figure: not in the earlier report."}
              </p>
            </div>
          </div>
          <Movers data={data} at={at} picks={picks} live={live} day={shortDate(day, withYear)} table={table} />
        </div>
      </div>
      <LevelTable ref={table} rows={live} at={at} day={shortDate(day, true)} />
    </section>
  );
}

/** How far a company's percent moved. Nothing where its shares on issue changed too much to compare. */
const moveOf = ({ now, then }: LevelRow, at: number) => {
  const { pct, like } = then[at]!;
  return pct === null || !like ? null : now - pct;
};

function Movers({
  data,
  at,
  picks,
  live,
  day,
  table,
}: {
  data: ShortLevels;
  at: number;
  picks: LevelPicks;
  live: readonly LevelRow[];
  day: string;
  table: RefObject<HTMLDetailsElement | null>;
}) {
  const picked = picks.then !== undefined || picks.now !== undefined;
  const fresh = newcomers(data, at);
  const rows = picked ? live : fresh.length > 0 ? fresh : data.rows;
  const title = !picked
    ? fresh.length > 0
      ? "New above 10%"
      : "Most shorted"
    : picks.then !== undefined && picks.now !== undefined
      ? picks.then === picks.now
        ? `Still ${levelName(picks.now)}`
        : `${levelName(picks.then)}, now ${levelName(picks.now)}`
      : picks.now !== undefined
        ? `${levelName(picks.now)} now`
        : `${levelName(picks.then!)} on ${day}`;
  const sorted = [...rows].sort((a, b) => (moveOf(b, at) ?? -Infinity) - (moveOf(a, at) ?? -Infinity)).slice(0, LISTED);
  return (
    <div className="sh-card sh-flow-side" aria-live="polite">
      <h3>{title}</h3>
      <p>
        {companies(rows.length)}, change since {day}
      </p>
      <ul>
        {sorted.map((row) => {
          const move = moveOf(row, at);
          return (
            <li key={row.code}>
              <span>
                <TextLink href={`/shorts/${row.code}`}>{row.name}</TextLink>
              </span>
              <span>{move === null ? "–" : signed(move, 2)}</span>
              <b>{fixed(row.now, 2)}%</b>
            </li>
          );
        })}
      </ul>
      {rows.length > sorted.length && (
        <div className="sh-flow-acts">
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              if (!table.current) return;
              table.current.open = true;
              table.current.querySelector("summary")?.focus();
            }}
          >
            All {companies(rows.length)}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The same companies as rows. Drawn when it is opened. */
function LevelTable({ ref, rows, at, day }: { ref: React.Ref<HTMLDetailsElement>; rows: readonly LevelRow[]; at: number; day: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details ref={ref} className="sh-disc" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="sh-disc-sum">
        <span className="sh-disc-title">The companies as a table</span>
        <span className="sh-disc-meta">{companies(rows.length)}</span>
        <Icon name="chevron-down" size={18} />
      </summary>
      {open && (
        <div className="sh-disc-body">
          <div className="sh-table-wrap sh-flow-table">
            <table className="sh-table sh-table--compact">
              <caption>
                No change is given for a company whose shares on issue moved by more than a tenth: its percent moved with them.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Company</th>
                  <th scope="col" className="is-num">
                    {day}
                  </th>
                  <th scope="col" className="is-num">
                    Now
                  </th>
                  <th scope="col" className="is-num">
                    Change
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const then = row.then[at]!.pct;
                  const move = moveOf(row, at);
                  return (
                    <tr key={row.code}>
                      <th scope="row">
                        <TextLink href={`/shorts/${row.code}`}>{row.name}</TextLink>
                      </th>
                      <td className="is-num">{then === null ? "–" : `${fixed(then, 2)}%`}</td>
                      <td className="is-num">{fixed(row.now, 2)}%</td>
                      <td className="is-num">{move === null ? "–" : signed(move, 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </details>
  );
}
