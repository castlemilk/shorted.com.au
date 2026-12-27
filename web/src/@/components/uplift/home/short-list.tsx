"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { downloadCSV } from "~/@/lib/csv-export";
import {
  HOME_PERIODS,
  HOME_RANKED,
  seriesDates,
  type HomePeriod,
  type HomeRow,
} from "~/@/lib/uplift/home-shorts";
import { useKept } from "../page/use-kept";
import { cx, fixed, signed } from "../format";
import { Button, Delta, NotComparable, TextLink } from "../primitives";
import { RangePicker } from "../range-picker";
import { Sparkline } from "../sparkline";
import { StockLogo } from "../stock-logo";

const STEP = 10;
const ROW_HEIGHT = 72;
const PENDING_ROWS = 3;

/**
 * The most shorted stocks, one dense row each with a trend that can be read. In its own
 * scroll box beside the headline on a wide screen, where nearing the end loads ten more; in
 * the page's own flow on a phone, with a button. The first ten are in the HTML.
 */
export function ShortList({
  initialRows,
  initialPeriod = "3m",
}: {
  initialRows: HomeRow[];
  initialPeriod?: HomePeriod;
}) {
  const [rows, setRows] = useKept("list rows", initialRows);
  /** The period the rows on screen are for; `wanted` runs ahead of it while one loads. */
  const [period, setPeriod] = useKept<HomePeriod>("list period", initialPeriod);
  const [wanted, setWanted] = useState<HomePeriod>(period);
  const [state, setState] = useState<"ready" | "more" | "period" | "failed">("ready");
  const request = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const ended = rows.length >= HOME_RANKED;
  const short = HOME_PERIODS.find(({ value }) => value === period)!.label;

  const load = async (next: HomePeriod, offset: number, fresh = false) => {
    const id = ++request.current;
    setWanted(next);
    setState(offset ? "more" : "period");
    try {
      const { loadRows } = await import("./load-rows");
      const loaded = await loadRows(next, STEP, offset, fresh);
      if (id !== request.current) return;
      if (loaded.length === 0) throw new Error("no rows");
      setRows((current) => {
        if (!offset) return loaded;
        const seen = new Set(current.map(({ code }) => code));
        return [...current, ...loaded.filter(({ code }) => !seen.has(code))].slice(0, HOME_RANKED);
      });
      setPeriod(next);
      if (!offset) box.current?.scrollTo({ top: 0 });
      setState("ready");
    } catch {
      if (id !== request.current) return;
      setWanted(period);
      setState("failed");
    }
  };
  // The saved copy of the ranking has no history, and a failed read has no rows at all. Read them
  // again from the browser, which may do better a moment later.
  const bare = rows.every(({ series }) => series.values.length < 2);
  useEffect(() => {
    if (bare) void load(period, 0);
    // Once, for the rows the page came with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const more = () => {
    if (state === "ready" && !ended) void load(period, rows.length);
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

  const status =
    state === "failed"
      ? "That did not load."
      : state === "more"
        ? `${rows.length} of ${HOME_RANKED}, loading ${STEP} more`
        : ended
          ? `All ${HOME_RANKED} shown`
          : rows.length === 0
            ? "Loading the ranking"
            : `${rows.length} of ${HOME_RANKED}`;

  return (
    <section className="sh-card sh-slist" aria-labelledby="most-shorted">
      <header className="sh-slist-bar">
        <h2 id="most-shorted" className="sh-slist-title">
          Most shorted ASX stocks
        </h2>
        <div className="sh-slist-tools">
          <RangePicker
            label="Trend and change over"
            options={HOME_PERIODS}
            value={wanted}
            onChange={(next) => {
              if (next !== wanted || state === "failed") void load(next, 0);
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            icon="refresh"
            aria-label="Refresh the list"
            title="Refresh the list"
            onClick={() => void load(period, 0, true)}
          />
          <Button
            variant="ghost"
            size="sm"
            icon="download"
            onClick={exportCsv}
            disabled={rows.length === 0}
            title="Download the rows on screen"
          >
            CSV
          </Button>
        </div>
      </header>
      <div className="sh-slist-cols" aria-hidden>
        <span>#</span>
        <span>Stock</span>
        <span>Short</span>
        <span>Change {short}</span>
        <span>Trend {short}</span>
      </div>
      <div
        ref={box}
        className={cx("sh-slist-scroll", state === "period" && "is-stale")}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A scroll region needs focus for arrow-key scrolling.
        tabIndex={0}
        role="region"
        aria-label="Ranked list"
        aria-busy={state === "more" || state === "period"}
        onScroll={(event) => {
          const el = event.currentTarget;
          if (el.scrollTop + el.clientHeight > el.scrollHeight - ROW_HEIGHT * 3) more();
        }}
      >
        <ol className="sh-slist-rows">
          {rows.map((row) => (
            <Row key={row.code} row={row} period={short} />
          ))}
          {(state === "more" || (rows.length === 0 && state !== "failed")) &&
            Array.from({ length: PENDING_ROWS }, (_, i) => <PendingRow key={i} />)}
        </ol>
        {rows.length === 0 && state === "failed" && (
          <p className="sh-slist-end" role="alert">
            <span>The ranking did not load. It is refreshed every day.</span>
          </p>
        )}
        {ended && (
          <p className="sh-slist-end">
            <span>That is the top {HOME_RANKED}.</span>
            <TextLink href="/shorts">See all reported positions</TextLink>
          </p>
        )}
      </div>
      <footer className="sh-slist-status">
        <span className="sh-slist-count sh-mono" role="status">
          {status}
        </span>
        {state === "failed" ? (
          <Button size="sm" onClick={() => void load(period, ended ? 0 : rows.length)}>
            Try again
          </Button>
        ) : (
          !ended && rows.length > 0 && (
            <Button className="sh-slist-more" onClick={more} disabled={state !== "ready"}>
              Load {STEP} more
            </Button>
          )
        )}
        <TextLink href="/shorts">All reported positions</TextLink>
      </footer>
    </section>
  );
}

function Row({ row, period }: { row: HomeRow; period: string }) {
  const { rank, code, name, pct, change, note, series } = row;
  return (
    <li className="sh-slist-li">
      <Link
        className="sh-slist-row"
        href={`/shorts/${code}`}
        prefetch={false}
        aria-label={`${code}, ${name}, rank ${rank}, ${fixed(pct, 2)}% short${
          change === null ? "" : `, ${signed(change, 2)} percentage points over ${period}`
        }`}
      >
        <span className="sh-slist-rank sh-num">{rank}</span>
        <StockLogo code={code} size={32} />
        <span className="sh-slist-id">
          <span className="sh-ticker-code">{code}</span>
          <span className="sh-slist-name">{name}</span>
        </span>
        <span className="sh-slist-si">
          <b className="sh-num">{fixed(pct, 2)}%</b>
        </span>
        <span className="sh-slist-ch">
          {change === null ? (
            <NotComparable note={note ?? "No comparable figure"} />
          ) : (
            <Delta value={change} />
          )}
        </span>
        <span className="sh-slist-trend">
          <Sparkline
            values={series.values}
            dates={seriesDates(series)}
            width={200}
            height={48}
            label={`${code} short interest, ${period}`}
            interactive
          />
        </span>
      </Link>
    </li>
  );
}

function PendingRow() {
  return (
    <li className="sh-slist-li is-pending" aria-hidden>
      <span className="sh-slist-row">
        <span />
        <span className="sh-pending" style={{ width: 32, height: 32, borderRadius: 8 }} />
        <span className="sh-slist-id">
          <span className="sh-pending" style={{ width: 48, height: 12 }} />
          <span className="sh-pending" style={{ width: 120, height: 10 }} />
        </span>
        <span className="sh-pending" style={{ width: 64, height: 14 }} />
        <span className="sh-pending" style={{ width: 56, height: 14 }} />
        <span className="sh-slist-trend">
          <span className="sh-pending" style={{ width: "100%", height: 40 }} />
        </span>
      </span>
    </li>
  );
}
