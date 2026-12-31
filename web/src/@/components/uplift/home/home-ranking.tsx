"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { downloadCSV } from "~/@/lib/csv-export";
import { longDay } from "~/@/lib/uplift/home-day";
import {
  HOME_PERIODS,
  HOME_RANKED,
  toHomeStock,
  type HomeFacts,
  type HomePeriod,
  type HomeRow,
  type HomeStock,
} from "~/@/lib/uplift/home-shorts";
import { useKept } from "../page/use-kept";
import { cx } from "../format";
import { Button, TextLink } from "../primitives";
import { RangePicker } from "../range-picker";
import { RankingRows, type HomeOrder } from "./ranking";

/** Under the list, so its code comes after the page's own. Its words are in the page from the start. */
const RestMap = dynamic(() => import("./rest-map").then((module) => module.RestMap));

const STEP = 10;
const WAITING_ROWS = 10;
const ORDERS = [
  { value: "change", label: "Change" },
  { value: "short", label: "Sold short" },
] as const;

/**
 * The ranking and the map of the companies after it. One period for both, and no company in
 * both: showing ten more takes ten tiles off the map and puts them in the list.
 */
export function HomeRanking({
  initialRows,
  initialStocks,
  facts,
  leaveOut,
  reported,
  asOf,
}: {
  initialRows: HomeRow[];
  /** All that are ranked, over three months. */
  initialStocks: HomeStock[];
  facts: Record<string, HomeFacts>;
  leaveOut: readonly string[];
  /** How many positions the report holds, funds included. */
  reported: number | null;
  /** The report's day, YYYY-MM-DD. */
  asOf: string | null;
}) {
  const [rows, setRows] = useKept("list rows", initialRows);
  /** The period the rows on screen are for; `wanted` runs ahead of it while one loads. */
  const [period, setPeriod] = useKept<HomePeriod>("list period", "3m");
  const [wanted, setWanted] = useState<HomePeriod>(period);
  const [order, setOrder] = useKept<HomeOrder>("list order", "short");
  const [state, setState] = useState<"ready" | "more" | "period" | "failed">("ready");
  const [everyone, setEveryone] = useKept<Partial<Record<HomePeriod, HomeStock[]>>>("map rows", {
    "3m": initialStocks,
  });
  const [mapFailed, setMapFailed] = useState(false);
  /** The period that did not load, said beside the picker that was pressed. */
  const [missed, setMissed] = useState<HomePeriod | null>(null);
  const request = useRef(0);
  /** What "Try again" asks for: the very thing that did not load. */
  const asked = useRef<Parameters<typeof load> | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const places = useRef<Map<string, number> | null>(null);
  const ended = rows.length >= HOME_RANKED;
  const periodName = HOME_PERIODS.find(({ value }) => value === period)!.name;
  const industries = useMemo(
    () => new Map(initialStocks.map(({ code, industry }) => [code, industry])),
    [initialStocks],
  );
  const known = useCallback(
    (loaded: HomeRow[]) =>
      loaded.map((row) => {
        const industry = industries.get(row.code);
        return industry ? { ...row, industry } : row;
      }),
    [industries],
  );

  const load = async (next: HomePeriod, count: number, offset: number, fresh = false) => {
    const id = ++request.current;
    asked.current = [next, count, offset, fresh];
    setWanted(next);
    setMissed(null);
    setState(offset ? "more" : "period");
    try {
      const { loadRows } = await import("./load-rows");
      const loaded = known(await loadRows(next, count, offset, fresh, leaveOut));
      if (id !== request.current) return;
      if (loaded.length === 0) throw new Error("no rows");
      setRows((current) => {
        if (!offset) return loaded;
        const seen = new Set(current.map(({ code }) => code));
        return [...current, ...loaded.filter(({ code }) => !seen.has(code))].slice(0, HOME_RANKED);
      });
      setPeriod(next);
      setState("ready");
    } catch {
      if (id !== request.current) return;
      setWanted(period);
      if (!offset) setMissed(next);
      setState("failed");
    }
  };
  // The saved copy of the ranking has no history, and a failed read has no rows at all. Read them
  // again from the browser, which may do better a moment later.
  const bare = rows.every(({ series }) => series.values.length < 2);
  useEffect(() => {
    if (bare) void load(period, STEP, 0);
    // Once, for the rows the page came with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The button goes with the last rows it fetched. A keyboard that was on it goes to the first of them.
  const count = rows.length;
  const before = useRef(count);
  useEffect(() => {
    const first = before.current;
    before.current = count;
    if (first && count >= HOME_RANKED && first < count && document.activeElement === document.body) {
      list.current?.children[first]?.querySelector("a")?.focus({ preventScroll: true });
    }
  }, [count, list]);

  // The map follows the list's period, a moment behind it: the list is what was pressed.
  const missing = initialStocks.length > 0 && !everyone[period];
  useEffect(() => {
    if (!missing) return;
    let gone = false;
    setMapFailed(false);
    void (async () => {
      try {
        const { loadRows } = await import("./load-rows");
        const loaded = known(await loadRows(period, HOME_RANKED, 0, false, leaveOut));
        if (gone) return;
        if (loaded.length === 0) throw new Error("no rows");
        setEveryone((current) => ({ ...current, [period]: loaded.map(toHomeStock) }));
      } catch {
        if (!gone) setMapFailed(true);
      }
    })();
    return () => {
      gone = true;
    };
  }, [missing, period, known, leaveOut, setEveryone]);

  const arrange = (next: HomeOrder) => {
    if (next === order) return;
    places.current = new Map(
      ([...(list.current?.children ?? [])] as HTMLElement[]).map((item) => [
        item.dataset.code ?? "",
        item.offsetTop,
      ]),
    );
    setOrder(next);
  };

  const exportCsv = () =>
    downloadCSV(
      rows.map((row) => ({
        code: row.code,
        name: row.name,
        pct: row.pct.toFixed(2),
        high: row.high.toFixed(2),
        low: row.low.toFixed(2),
      })),
      `shorted-top-shorts-${new Date().toISOString().slice(0, 10)}.csv`,
      {
        code: "Stock Code",
        name: "Company Name",
        pct: "Short %",
        high: "Max Short %",
        low: "Min Short %",
      },
    );

  const listed = useMemo(() => new Set(rows.map(({ code }) => code)), [rows]);
  const rest = useMemo(
    () => (everyone[period] ?? initialStocks).filter(({ code }) => !listed.has(code)),
    [everyone, period, initialStocks, listed],
  );
  const loading = state === "more" || state === "period";

  return (
    <>
      <section className="sh-wide sh-rk" aria-labelledby="most-shorted">
        <header className="sh-rk-bar">
          <h2 id="most-shorted">The ranking</h2>
          <RangePicker
            label="Period"
            options={HOME_PERIODS}
            value={wanted}
            onChange={(next) => {
              if (next !== wanted || state === "failed") {
                void load(next, Math.max(STEP, rows.length), 0);
              }
            }}
          />
        </header>
        <div className="sh-rk-head">
          {missed && rows.length > 0 ? (
            <span className="sh-rk-missed" role="alert">
              {HOME_PERIODS.find(({ value }) => value === missed)!.label} did not load.{" "}
              <button type="button" onClick={() => asked.current && void load(...asked.current)}>
                Try again
              </button>
            </span>
          ) : (
            <span className="sh-rk-key" aria-hidden>
              <i /> High and low
            </span>
          )}
          <span className="sh-rk-orders" role="group" aria-label="Order by">
            {ORDERS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className={cx("sh-rk-order", order === value && "is-on")}
                aria-pressed={order === value}
                onClick={() => arrange(value)}
              >
                {label}
                <span aria-hidden>↓</span>
              </button>
            ))}
          </span>
        </div>
        {rows.length > 0 ? (
          <RankingRows
            rows={rows}
            order={order}
            period={periodName}
            facts={facts}
            busy={state === "period"}
            list={list}
            places={places}
          />
        ) : state === "failed" ? (
          <p className="sh-rk-none" role="alert">
            The ranking did not load. The search above still works.
          </p>
        ) : (
          <WaitingRows />
        )}
        <footer className="sh-rk-foot">
          {state === "failed" && !(missed && rows.length > 0) ? (
            <>
              {rows.length > 0 && <span role="alert">That did not load.</span>}
              <Button
                className="sh-btn--ink"
                onClick={() => asked.current && void load(...asked.current)}
              >
                Try again
              </Button>
            </>
          ) : (
            !ended &&
            rows.length > 0 && (
              <Button
                className="sh-btn--ink"
                // Not `disabled`: a keyboard would lose its place each time.
                aria-disabled={loading}
                onClick={() => !loading && void load(period, STEP, rows.length)}
              >
                {state === "more" ? "Loading 10 more" : "Show 10 more"}
              </Button>
            )
          )}
          <TextLink href="/shorts">
            {reported ? `All ${reported.toLocaleString("en-AU")} reported positions` : "All reported positions"}
          </TextLink>
          <span className="sh-visually-hidden" role="status">
            {loading ? "Loading" : `${rows.length} of ${HOME_RANKED} shown`}
          </span>
          <span className="sh-rk-tools">
            <Button
              variant="ghost"
              icon="refresh"
              aria-label="Refresh the list"
              title="Refresh the list"
              disabled={loading}
              onClick={() => void load(period, Math.max(STEP, rows.length), 0, true)}
            />
            <Button
              variant="ghost"
              icon="download"
              aria-label="Download these rows as CSV"
              title="Download these rows as CSV"
              disabled={rows.length === 0}
              onClick={exportCsv}
            />
          </span>
        </footer>
        <p className="sh-rk-note">
          {asOf && `ASIC’s report for ${longDay(asOf)}. `}Positions are published four trading days
          after the trade. <TextLink href="/methodology">How the data works</TextLink>
        </p>
      </section>
      {rest.length > 0 && (
        <RestMap
          stocks={rest}
          // Until a period's own figures are here the tiles hold three months, and say so.
          periodName={missing ? HOME_PERIODS.find(({ value }) => value === "3m")!.name : periodName}
          stale={missing && !mapFailed}
          failed={missing && mapFailed}
        />
      )}
    </>
  );
}

/** As tall as the rows they stand for, so nothing moves when those come. */
function WaitingRows() {
  return (
    <ol className="sh-rk-rows" aria-hidden>
      {Array.from({ length: WAITING_ROWS }, (_, index) => (
        <li
          key={index}
          className="sh-rk-li is-waiting"
          style={{ "--i": index } as React.CSSProperties}
        >
          <span className="sh-rk-row">
            <span className="sh-rk-n" />
            <span className="sh-wait" style={{ width: 38, height: 38, borderRadius: 9 }} />
            <span className="sh-rk-id">
              <span className="sh-wait" style={{ width: "72%" }} />
              <span className="sh-wait" style={{ width: "48%" }} />
            </span>
            <span className="sh-rk-line">
              <span className="sh-wait" />
            </span>
            <span className="sh-rk-ch" />
            <span className="sh-rk-si">
              <span className="sh-wait" style={{ width: "4ch" }} />
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
