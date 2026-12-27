"use client";

import { useMemo, useRef, useState } from "react";
import type { HomePeriod } from "~/@/lib/uplift/home-shorts";
import {
  MORE_POSITIONS,
  POSITION_PERIODS,
  POSITION_VIEWS,
  lowAndHigh,
  movers,
  samePositions,
  type PositionView,
  type Positions,
} from "~/@/lib/uplift/positions";
import type { TopStock } from "~/@/lib/uplift/top-stocks";
import { useKept } from "../page/use-kept";
import { cx, fixed } from "../format";
import { StockCell } from "../page/stock-cell";
import { ViewTabs } from "../page/view-tabs";
import { Button, Delta, NotComparable } from "../primitives";
import { RangePicker } from "../range-picker";
import { Sparkline } from "../sparkline";

const FIRST_PERIOD: HomePeriod = "3m";

/** Every reported position, most shorted first, and what moved most among those shown. */
export function PositionList({ initial }: { initial: Positions }) {
  const [view, setView] = useKept<PositionView>("positions view", "all");
  const [period, setPeriod] = useKept<HomePeriod>("positions period", FIRST_PERIOD);
  /** Runs ahead of `period` while another one loads. */
  const [wanted, setWanted] = useState<HomePeriod>(period);
  const [list, setList] = useKept("positions rows", initial);
  const [state, setState] = useState<"ready" | "more" | "period" | "failed">("ready");
  const request = useRef(0);
  const { stocks, next, ended } = list;
  const over = POSITION_PERIODS.find(({ value }) => value === period)?.name ?? "";
  const { rose, fell, widest } = useMemo(() => movers(stocks), [stocks]);

  const load = async (into: HomePeriod, more: boolean) => {
    const id = ++request.current;
    setWanted(into);
    setState(more ? "more" : "period");
    try {
      const { loadPositions } = await import("./load-positions");
      const answer = await loadPositions(
        into,
        more ? stocks : [],
        more ? { offset: next, limit: MORE_POSITIONS } : samePositions(next),
      );
      if (id !== request.current) return;
      if (answer.stocks.length === 0) throw new Error("no rows");
      setList(answer);
      setPeriod(into);
      setState("ready");
    } catch {
      if (id !== request.current) return;
      setWanted(period);
      setState("failed");
    }
  };

  const among = ended ? "every reported position" : `the ${stocks.length} most shorted, which are those loaded so far`;
  const busy = state === "period";

  return (
    <section className="sh-section" aria-label="Short positions">
      <div className="sh-tool-bar">
        <ViewTabs id="positions" label="Show" options={POSITION_VIEWS} value={view} onChange={setView} />
        <RangePicker
          label="Change over"
          options={POSITION_PERIODS}
          value={wanted}
          onChange={(chosen) => {
            if (chosen !== wanted) void load(chosen, false);
          }}
        />
      </div>
      <div
        id="positions-panel"
        role="tabpanel"
        aria-labelledby={`positions-${view}`}
        className={cx("sh-pos-panel", busy && "is-stale")}
        aria-busy={busy}
      >
        {stocks.length === 0 ? (
          <div className="sh-empty">
            <p>The list did not load. It is refreshed every day.</p>
            <Button icon="refresh" disabled={busy} onClick={() => void load(period, false)}>
              {busy ? "Loading" : "Try again"}
            </Button>
          </div>
        ) : view === "all" ? (
          <PositionTable
            stocks={stocks}
            over={over}
            caption={`Short interest as a percentage of shares on issue. Change, low, high and trend are over ${over}. n/c marks a stock whose two ends cannot be compared.`}
          />
        ) : view === "moves" ? (
          <div className="sh-cols">
            {(
              [
                ["Biggest increases", rose, "No position rose."],
                ["Biggest decreases", fell, "No position fell."],
              ] as const
            ).map(([title, rows, none]) => (
              <div key={title} className="sh-pos-half">
                <h2>{title}</h2>
                <PositionTable
                  stocks={rows}
                  over={over}
                  placed
                  half
                  none={none}
                  caption={`Up to ten, over ${over}, from ${among}.`}
                />
              </div>
            ))}
          </div>
        ) : (
          <PositionTable
            stocks={widest}
            over={over}
            placed
            range
            caption={`The ten widest ranges over ${over}, from ${among}. The range is the period’s high less its low.`}
          />
        )}
      </div>
      {state === "failed" && stocks.length > 0 && (
        <p role="alert">That did not load. Please try it again.</p>
      )}
      {stocks.length > 0 && (
        <div className="sh-pos-more">
          <span className="sh-muted" role="status">
            {ended ? `All ${stocks.length} positions are shown.` : `${stocks.length} positions shown.`}
          </span>
          {!ended && (
            <Button
              disabled={state === "more" || busy}
              onClick={() => void load(period, true)}
            >
              {state === "more" ? "Loading" : `Show ${MORE_POSITIONS} more`}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function PositionTable({
  stocks,
  over,
  caption,
  none,
  placed,
  range,
  half,
}: {
  stocks: readonly TopStock[];
  over: string;
  caption: string;
  none?: string;
  /** Number the rows by their place in this list, and not by how shorted they are. */
  placed?: boolean;
  /** Show the range in place of the change. */
  range?: boolean;
  /** One of two tables side by side: the trend is left to the full list. */
  half?: boolean;
}) {
  return (
    <div className="sh-table-wrap">
      <table className={cx("sh-table", !half && "sh-toplist")}>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Stock</th>
            <th scope="col" className="is-num">
              Short
            </th>
            <th scope="col" className={cx("is-num", !half && "is-wide")}>
              {range ? "High less low" : "Change"}
            </th>
            <th scope="col" className="is-num is-wide">
              Low to high
            </th>
            {!half && (
              <th scope="col" className="is-num">
                Trend
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {stocks.map((stock, index) => {
            const [low, high] = lowAndHigh(stock);
            const moved = range ? (
              `${fixed(stock.range, 2)} pp`
            ) : stock.change === null ? (
              <NotComparable note={stock.note ?? "No comparable figure"} />
            ) : (
              <Delta value={stock.change} />
            );
            return (
              <tr key={stock.code}>
                <td className="sh-rank sh-num">{placed ? index + 1 : stock.rank}</td>
                <th scope="row">
                  <StockCell code={stock.code} name={stock.name} />
                </th>
                <td className="is-num">
                  {fixed(stock.pct, 2)}%
                  {/* As in the top 100: a phone stacks the two, to have room for the chart. */}
                  {!half && <span className="sh-toplist-moved">{moved}</span>}
                </td>
                <td className={cx("is-num", !half && "is-wide")}>{moved}</td>
                <td className="is-num is-wide">
                  {fixed(low, 2)}% to {fixed(high, 2)}%
                </td>
                {!half && (
                  <td className="is-num sh-toplist-trend">
                    <Sparkline
                      values={stock.trend}
                      width={132}
                      height={40}
                      label={`${stock.code} short interest, ${over}`}
                    />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {stocks.length === 0 && <p className="sh-table-none">{none ?? "No stock to show."}</p>}
    </div>
  );
}
