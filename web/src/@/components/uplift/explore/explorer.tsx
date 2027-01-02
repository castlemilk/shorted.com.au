"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { EmbedDialog } from "~/@/components/ui/embed-dialog";
import { downloadCSV } from "~/@/lib/csv-export";
import { longDay } from "~/@/lib/uplift/home-day";
import { arrange, before, inSector, MOVED, ORDERS, reading, type Company, type Only, type Order } from "~/@/lib/uplift/explore";
import { HOME_PERIODS, type HomeFacts, type HomePeriod } from "~/@/lib/uplift/home-shorts";
import { SECTORS } from "~/@/lib/uplift/sectors";
import { cx } from "../format";
import { useKept } from "../page/use-kept";
import { Button, TextLink } from "../primitives";
import { RangePicker } from "../range-picker";
import { SearchButton } from "../search/search-button";
import { CompanyCard } from "./company-card";
import { Ladder } from "./ladder";
import { useCompanies } from "./use-companies";
import { useMoreRows } from "./use-more-rows";
import { ViewPicker, type View } from "./view-picker";

// The page opens on the ladder. The other three come when they are wanted.
const loading = () => <div className="sh-ex-wait" aria-busy />;
const Treemap = dynamic(() => import("./treemap").then((m) => m.Treemap), { loading });
const TreemapKey = dynamic(() => import("./treemap").then((m) => m.TreemapKey));
const Field = dynamic(() => import("./field").then((m) => m.Field), { loading });
const Lines = dynamic(() => import("./lines").then((m) => m.Lines), { loading });

const STEP = 10;
/** From here the chosen company has a place beside the view. Under it, it opens where it was pressed. */
const WIDE = "(min-width: 1000px)";
const isWide = () => window.matchMedia(WIDE).matches;
function onWidth(listener: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/**
 * The home page's explorer: the hundred most shorted companies, seen four ways. The order, the
 * period, the industry and the chosen company stay as the view changes, and the headline is the
 * answer to whatever they are set to.
 */
export function Explorer({
  initial,
  headline,
  named,
  facts,
  leaveOut,
  reported,
  asOf,
  incomplete = false,
}: {
  /** The hundred over three months, the first ten with their history. */
  initial: Company[];
  /** What the newest report says, for the page as it opens. */
  headline: string | null;
  /** The companies that the headline speaks of. */
  named: readonly string[];
  facts: Record<string, HomeFacts>;
  leaveOut: readonly string[];
  /** How many positions the report holds, funds included. */
  reported: number | null;
  /** The report's day, YYYY-MM-DD. */
  asOf: string | null;
  /** The newest report was left out: what is read later takes its places from `initial`. */
  incomplete?: boolean;
}) {
  const wide = useSyncExternalStore(onWidth, isWide, () => true);
  const [view, setView] = useKept<View>("explorer view", "ladder");
  const [order, setOrder] = useKept<Order>("explorer order", "short");
  const [only, setOnly] = useKept<Only>("explorer industry", "all");
  const [chosen, setChosen] = useKept<string | null>("explorer company", null);
  const [count, setCount] = useKept("explorer rows", STEP);
  const read = useCompanies({ initial, leaveOut, incomplete });
  const { companies, whole, period, complete } = read;
  const periodName = HOME_PERIODS.find(({ value }) => value === period)!.name;

  const list = useMemo(() => arrange(companies, only, order), [companies, only, order]);
  const rows = useMemo(() => list.slice(0, count), [list, count]);
  const byCode = useMemo(() => new Map(companies.map((company) => [company.code, company])), [companies]);
  const picked =
    (chosen === null ? undefined : byCode.get(chosen)) ??
    (wide ? (list[0] ?? inSector(companies, only)[0]) : undefined) ??
    null;

  // A line that is on screen and has not come is asked for, with all the others.
  const drawn = view === "ladder" ? rows : view === "lines" ? list.slice(0, STEP) : [];
  const lacks = [...drawn, ...(picked ? [picked] : [])].some(({ series }) => !series || series.values.length < 2);
  useEffect(() => {
    if (lacks || companies.length === 0) complete();
  }, [lacks, companies.length, complete]);

  const body = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // The first ten wait for a press. After it, the others come as the reader scrolls to them.
  const scrolled = count > STEP;
  const more = useLatest(() => setCount(Math.min(rows.length + STEP, list.length)));
  useMoreRows(view === "ladder" && scrolled && rows.length < list.length, end, button, more);
  // A keyboard that pressed for more goes on to the first of them.
  const next = useRef<number | null>(null);
  useEffect(() => {
    if (next.current === null) return;
    body.current?.querySelectorAll<HTMLElement>(".sh-ex-row")[next.current]?.focus({ preventScroll: true });
    next.current = null;
  }, [rows.length]);

  /** Another question: its answer is the first company, and the list starts again. */
  const ask = (change: () => void) => {
    change();
    setChosen(null);
    setCount(STEP);
  };
  /** The same companies another way, or over another time: the list starts again, and the company stays. */
  const turn = (change: () => void) => {
    change();
    setCount(STEP);
  };
  const pick = useLatest((code: string) => setChosen(!wide && code === chosen ? null : code));
  // Nobody looks for Other. Its companies are in every view all the same.
  const sectors = useMemo(
    () =>
      SECTORS.map((sector) => ({ ...sector, size: inSector(companies, sector.id).length })).filter(
        ({ id, size }) => size > 0 && id !== "other",
      ),
    [companies],
  );
  const words = reading(companies, only, order, headline);
  const card = picked && (
    <CompanyCard
      company={picked}
      companies={companies}
      fact={facts[picked.code]}
      whole={whole || !!read.missed}
      periodName={periodName}
      onPick={pick}
    />
  );
  const drawing = { companies, only, order, picked: picked?.code ?? null, whole, periodName, onPick: pick };
  const missed = read.missed && HOME_PERIODS.find(({ value }) => value === read.missed)!;

  return (
    <section className="sh-ex" aria-labelledby="home-title">
      <header className="sh-ex-top">
        <div>
          <h1 id="home-title">Australia’s most shorted stocks</h1>
          {words && (
            <p className={cx("sh-ex-say", words.length > LONG && "is-long")} aria-live="polite">
              {words}
            </p>
          )}
        </div>
        <div className="sh-at-search">
          <SearchButton large />
        </div>
      </header>

      <div className="sh-ex-controls">
        <ViewPicker value={view} onChange={(next) => next !== view && turn(() => setView(next))} />
        <div className="sh-ex-pills">
          <RangePicker label="Order" options={ORDERS} value={order} onChange={(next) => ask(() => setOrder(next))} />
          <RangePicker label="Period" options={HOME_PERIODS} value={read.wanted} onChange={(next) => turn(() => read.choose(next))} />
        </div>
        <div className="sh-ex-menus">
          <Menu label="Order" value={order} onChange={(next) => ask(() => setOrder(next as Order))}>
            {ORDERS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Menu>
          <Menu label="Industry" value={only} onChange={(next) => ask(() => setOnly(next as Only))}>
            <option value="all">Any industry</option>
            {sectors.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Menu>
          <Menu label="Period" value={read.wanted} onChange={(next) => turn(() => read.choose(next as HomePeriod))}>
            {HOME_PERIODS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Menu>
        </div>
        <div className="sh-ex-only" role="group" aria-label="Industry">
          <button type="button" aria-pressed={only === "all"} onClick={() => ask(() => setOnly("all"))}>
            All
          </button>
          {sectors.map(({ id, name, size }) => (
            <button key={id} type="button" aria-pressed={only === id} onClick={() => ask(() => setOnly(id))}>
              {name} <small>{size}</small>
            </button>
          ))}
        </div>
      </div>
      {missed && companies.length > 0 && (
        <p className="sh-ex-missed" role="alert">
          {missed.value === period ? "Some of the charts did not load." : `${missed.label} did not load.`}{" "}
          <button type="button" onClick={read.retry}>
            Try again
          </button>
        </p>
      )}

      <div className="sh-ex-body" ref={body}>
        <div className={cx("sh-ex-view", read.stale && "is-stale")} aria-busy={read.reading}>
          {companies.length === 0 ? (
            missed ? (
              <p className="sh-ex-none" role="alert">
                The ranking did not load. The search above still works.{" "}
                <button type="button" onClick={read.retry}>
                  Try again
                </button>
              </p>
            ) : (
              <WaitingRows />
            )
          ) : view === "treemap" ? (
            <Treemap {...drawing} />
          ) : view === "field" ? (
            <Field {...drawing} />
          ) : list.length === 0 ? (
            <p className="sh-ex-none">No company to show. Try another industry, or a longer period.</p>
          ) : view === "lines" ? (
            <Lines {...drawing} companies={list} named={only === "all" ? named : []} />
          ) : (
            <Ladder
              companies={rows}
              among={scrolled ? list : rows}
              order={order}
              picked={drawing.picked}
              whole={whole || !!read.missed}
              periodName={periodName}
              below={!wide && card}
              onPick={pick}
            />
          )}
          {!wide && view !== "ladder" && card}
          <footer className="sh-ex-foot" ref={end}>
            <p className="sh-ex-key">
              <Key view={view} periodName={periodName} since={sinceOf(companies)} />
            </p>
            {asOf && <p>ASIC, {longDay(asOf, true)}</p>}
          </footer>
          <div className="sh-ex-more">
            {view === "ladder" && rows.length < list.length && (
              <Button
                ref={button}
                className="sh-btn--ink"
                onClick={(event) => {
                  // A keyboard's press has no clicks to count. A mouse or a finger is done with the button.
                  if (event.detail === 0) next.current = rows.length;
                  else event.currentTarget.blur();
                  more();
                }}
              >
                Show {Math.min(STEP, list.length - rows.length)} more
              </Button>
            )}
            <TextLink href="/shorts">
              {reported ? `All ${reported.toLocaleString("en-AU")} reported positions` : "All reported positions"}
            </TextLink>
            <span className="sh-visually-hidden" role="status">
              {read.reading ? "Loading" : view === "ladder" ? `${rows.length} of ${list.length} shown` : ""}
            </span>
            <span className="sh-ex-tools">
              {view === "treemap" && <EmbedDialog target={{ kind: "treemap", period: "3m" }} />}
              <Button
                variant="ghost"
                icon="refresh"
                aria-label="Refresh the figures"
                title="Refresh the figures"
                disabled={read.reading}
                onClick={read.refresh}
              />
              <Button
                variant="ghost"
                icon="download"
                aria-label="Download these companies as CSV"
                title="Download these companies as CSV"
                disabled={list.length === 0}
                onClick={() => exportCsv(list, periodName)}
              />
            </span>
          </div>
        </div>
        {wide && <aside className="sh-ex-side">{card}</aside>}
      </div>
    </section>
  );
}

/** A headline past this many letters is set smaller. */
const LONG = 52;

/** The day most of the histories start on, for the key. */
function sinceOf(companies: readonly Company[]): string | null {
  const counts = new Map<string, number>();
  for (const { series } of companies) if (series?.start) counts.set(series.start, (counts.get(series.start) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function Key({ view, periodName, since }: { view: View; periodName: string; since: string | null }) {
  if (view === "treemap") return <TreemapKey periodName={periodName} />;
  if (view === "lines") return <span>The first ten, over {periodName}</span>;
  if (view === "field") {
    return (
      <>
        <span data-key="up">Up {MOVED} points or more over {periodName}</span>
        <span data-key="still">Less than that</span>
        <span data-key="down">Down {MOVED} or more</span>
      </>
    );
  }
  return (
    <>
      <span data-key="was">{since ? longDay(since, periodName.includes("year") || periodName.includes("record")) : `${periodName} ago`}</span>
      <span data-key="up">Added since</span>
      <span data-key="down">Dropped since</span>
    </>
  );
}

/** One choice for a narrow screen, in the phone's own list. */
function Menu({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {children}
    </select>
  );
}

/** As tall as the rows they stand for, so nothing moves when those come. */
function WaitingRows() {
  return (
    <ol className="sh-ex-waiting" aria-hidden>
      {Array.from({ length: STEP }, (_, index) => (
        <li key={index}>
          <span className="sh-wait" />
        </li>
      ))}
    </ol>
  );
}

const exportCsv = (companies: readonly Company[], periodName: string) =>
  downloadCSV(
    companies.map((company) => ({
      code: company.code,
      name: company.name,
      pct: company.pct.toFixed(2),
      before: before(company)?.toFixed(2) ?? "",
      change: company.change?.toFixed(2) ?? "",
    })),
    `shorted-top-shorts-${new Date().toISOString().slice(0, 10)}.csv`,
    {
      code: "Stock Code",
      name: "Company Name",
      pct: "Short %",
      before: `Short % ${periodName} ago`,
      change: "Change in points",
    },
  );

/** A function that stays the same while what it does moves on, for rows that are drawn once. */
function useLatest<A extends unknown[]>(run: (...args: A) => void) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  const [stable] = useState(() => (...args: A) => latest.current(...args));
  return stable;
}
