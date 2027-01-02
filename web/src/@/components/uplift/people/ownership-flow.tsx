"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { institutionHref, kindInfo, registerHref } from "~/@/lib/ownership/kinds";
import {
  COLUMNS,
  COLUMN_TITLES,
  REST,
  back,
  choose,
  chosen,
  drawFlow,
  figureOf,
  hasPicks,
  money,
  type Column,
  type FlowBox,
  type Measure,
  type Picks,
  type Ruler,
} from "~/@/lib/uplift/flow-chart";
import { FLOW_KINDS, type FlowKind, type FlowStake, type OwnershipFlowData } from "~/@/lib/uplift/ownership-flow";
import { cx, shortDate } from "../format";
import { Button, ButtonLink, Icon, TextLink } from "../primitives";

/** Under this width the chart shows two columns at a time. */
const PAIR_BELOW = 720;
/** From this width the figures stand beside the chart. */
const SIDE_FROM = 1120;
const SIDE = 340 + 24;
const MEASURES: readonly { id: Measure; label: string }[] = [
  { id: "value", label: "Estimated value" },
  { id: "count", label: "Number of stakes" },
];
const SHOWN = 50;
const PAIRS: readonly (readonly [Column, Column])[] = [
  ["kind", "holder"],
  ["holder", "industry"],
  ["industry", "code"],
];
const STEP_NAMES = ["Type", "Holder", "Industry"];

const kindName = (kind: FlowKind) => kindInfo(kind).plural;
const WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const inWords = (count: number) => WORDS[count] ?? String(count);
const stakesWord = (count: number) => `${count.toLocaleString("en-AU")} ${count === 1 ? "stake" : "stakes"}`;
const sumOf = (stakes: readonly FlowStake[]) => stakes.reduce((sum, stake) => sum + stake[5], 0);
const shareOf = (part: number, whole: number) => {
  const share = whole > 0 ? (part / whole) * 100 : 0;
  return share > 0 && share < 1 ? "under 1%" : `${Math.round(share)}%`;
};

/** Wider than any of the site's faces sets it, for where nothing can measure. */
const guess: Ruler = (text) => text.length * 8.6;

/** Measures words in the face the boxes use, and again once that face has loaded. */
function useRuler(host: HTMLElement | null): Ruler {
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    let gone = false;
    void document.fonts?.ready.then(() => {
      if (!gone) setLoaded((count) => count + 1);
    });
    return () => void (gone = true);
  }, []);
  return useMemo(() => {
    void loaded;
    const pen = host ? document.createElement("canvas").getContext("2d") : null;
    if (!pen || !host) return guess;
    pen.font = `600 14.5px ${getComputedStyle(host).fontFamily}`;
    const known = new Map<string, number>();
    return (text) => {
      let width = known.get(text);
      if (width === undefined) known.set(text, (width = Math.ceil(pen.measureText(text).width) + 1));
      return width;
    };
  }, [host, loaded]);
}

function useWidth(host: HTMLElement | null): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!host) return;
    setWidth(host.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setWidth(host.clientWidth));
    watch.observe(host);
    return () => watch.disconnect();
  }, [host]);
  return width || 1180;
}

/** The sentence over the chart: who holds the most of what is drawn. */
function headline(data: OwnershipFlowData): string {
  const [top] = FLOW_KINDS.map((kind) => ({
    kind,
    count: data.holders.filter((one) => one.kind === kind).length,
    value: sumOf(chosen(data, { kind })),
  })).sort((a, b) => b.value - a.value);
  const share = shareOf(top!.value, sumOf(data.stakes));
  const { label, plural } = kindInfo(top!.kind);
  const who = top!.count === 1 ? `One ${label.toLowerCase()} holds` : `${inWords(top!.count)} ${plural.toLowerCase()} hold`;
  return `${who} ${share} of these stakes by value`;
}

/**
 * What ten big institutions have declared, followed from the type of holder to the company. Any
 * name can be chosen: the chart narrows to what runs through it and the figures open beside it.
 * A type of holder keeps one colour all the way across.
 */
export function OwnershipFlow({ data }: { data: OwnershipFlowData }) {
  const id = useId();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDetailsElement>(null);
  const [picks, setPicks] = useState<Picks>({});
  const [measure, setMeasure] = useState<Measure>("value");
  const [step, setStep] = useState(0);
  const [over, setOver] = useState<string | null>(null);
  /** The box the Tab key lands on in each column: the last one the arrows reached. */
  const [stops, setStops] = useState<Record<number, string>>({});
  const ruler = useRuler(host);
  const width = useWidth(host);

  const pairs = width < PAIR_BELOW;
  const picked = hasPicks(picks);
  const beside = picked && width >= SIDE_FROM;
  const columns: readonly Column[] = pairs ? PAIRS[step]! : COLUMNS;
  const drawing = useMemo(
    () => drawFlow(data, picks, { width: beside ? width - SIDE : width, measure, ruler, kindName, columns }),
    [data, picks, beside, width, measure, ruler, columns],
  );
  const live = useMemo(() => chosen(data, picks), [data, picks]);

  const pick = (box: FlowBox) => {
    const next = choose(data, picks, columns[box.column]!, box.id);
    setPicks(next);
    setOver(null);
    // On a phone a choice moves the pair along, to what that name holds.
    if (pairs && box.column === 0 && step < PAIRS.length - 1 && next[columns[0]!] !== undefined) setStep(step + 1);
  };

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && picked) {
      event.preventDefault();
      setPicks(back(picks));
      return;
    }
    const from = (event.target as HTMLElement).closest<HTMLElement>("[data-box]")?.dataset.box;
    const here = drawing.boxes.find((box) => box.key === from);
    const [down, along] = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[event.key] ?? [0, 0];
    if (!here || (!down && !along)) return;
    event.preventDefault();
    const column = drawing.boxes.filter((box) => box.column === here.column + along! && box.id !== REST);
    // Across, the keys follow the thickest stream.
    const ends = drawing.streams.flatMap(({ from: left, to: right }) =>
      along === 1 && left === here.key ? [right] : along === -1 && right === here.key ? [left] : [],
    );
    const next = down ? column[column.indexOf(here) + down] : column.find((box) => box.key === ends.find((end) => !end.endsWith(`|${REST}`)));
    if (!next) return;
    setStops((held) => ({ ...held, [next.column]: next.key }));
    stage.current?.querySelector<HTMLElement>(`[data-box="${next.key}"]`)?.focus();
  };

  const stopIn = (column: number) => {
    const boxes = drawing.boxes.filter((box) => box.column === column && box.id !== REST);
    return (boxes.find((box) => box.key === stops[column]) ?? boxes.find((box) => !box.aside) ?? boxes[0])?.key;
  };
  const tabStops = new Set(columns.map((_, column) => stopIn(column)));
  const isPicked = (box: FlowBox) => {
    const column = columns[box.column]!;
    return picks[column] !== undefined && String(picks[column]) === box.id;
  };

  const kinds = FLOW_KINDS.filter((kind) => data.holders.some((one) => one.kind === kind));
  const crumbs = COLUMNS.flatMap((column) => {
    const choice = picks[column];
    if (choice === undefined) return [];
    return [{ column, name: nameOf(data, column, choice) }];
  });

  return (
    <section className="sh-section sh-flow-part" aria-labelledby={`${id}-title`}>
      <div className="sh-section-head">
        <div>
          <h2 id={`${id}-title`}>{headline(data)}</h2>
          <p className="sh-section-sub">
            {inWords(data.holders.length)} big {data.holders.length === 1 ? "institution" : "institutions"}, followed from the type of holder to the companies they have declared 5% or
            more of. Pick a name and the rest steps back.
          </p>
        </div>
        <div className="sh-flow-seg" role="group" aria-label="Measure">
          {MEASURES.map((one) => (
            <button key={one.id} type="button" aria-pressed={measure === one.id} onClick={() => setMeasure(one.id)}>
              {one.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={setHost} className="sh-flow">
        {pairs && (
          <div className="sh-flow-seg sh-flow-steps" role="group" aria-label="Part of the chart">
            {STEP_NAMES.map((name, index) => (
              <button key={name} type="button" aria-pressed={step === index} onClick={() => setStep(index)}>
                {name}
              </button>
            ))}
          </div>
        )}
        {picked && (
          <ul className="sh-flow-crumbs" aria-label="Chosen">
            {crumbs.map(({ column, name }) => (
              <li key={column}>
                <button
                  type="button"
                  aria-label={`Let ${name} go`}
                  onClick={() => setPicks(column === "kind" ? { ...picks, kind: undefined, holder: undefined } : { ...picks, [column]: undefined })}
                >
                  <span>{name}</span>
                  <Icon name="close" size={14} />
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="is-plain" onClick={() => setPicks({})}>
                Show everything
              </button>
            </li>
          </ul>
        )}

        <div className={cx("sh-flow-body", beside && "is-beside")}>
          <div>
            <div className="sh-flow-heads" aria-hidden>
              {drawing.columns.map(({ column, x, width: room }) => (
                <span key={column} style={{ left: x, width: room }}>
                  {COLUMN_TITLES[column]}
                </span>
              ))}
            </div>
            {/* The keys move between the buttons inside, which take the focus. */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
            <div
              ref={stage}
              className={cx("sh-flow-stage", pairs && "is-pair")}
              role="group"
              aria-label="Flow chart. Arrow keys move between names, Enter chooses one and Escape steps back."
              style={{ height: drawing.height }}
              onKeyDown={keys}
              onPointerLeave={() => setOver(null)}
              onBlur={() => setOver(null)}
            >
              <svg width={drawing.width} height={drawing.height} viewBox={`0 0 ${drawing.width} ${drawing.height}`} aria-hidden>
                <defs>
                  {drawing.columns.slice(0, -1).flatMap(({ x, width: room, column }, gap) =>
                    kinds.map((kind) => {
                      // A hue grows lighter with every column it passes.
                      const at = COLUMNS.indexOf(column);
                      return (
                        <linearGradient
                          key={`${gap}${kind}`}
                          id={`${id}-${gap}-${kind}`}
                          gradientUnits="userSpaceOnUse"
                          x1={x + room}
                          x2={drawing.columns[gap + 1]!.x}
                          y1={0}
                          y2={0}
                          data-kind={kind}
                        >
                          <stop offset={0} style={{ "--at": `${at * 33}%` } as CSSProperties} />
                          <stop offset={1} style={{ "--at": `${(at + 1) * 33}%` } as CSSProperties} />
                        </linearGradient>
                      );
                    }),
                  )}
                </defs>
                {drawing.streams.map((stream) => (
                  <path
                    key={`${stream.from}${stream.to}${stream.kind}`}
                    d={stream.path}
                    fill={`url(#${id}-${stream.gap}-${stream.kind})`}
                    className={cx("sh-flow-stream", over !== null && over !== stream.from && over !== stream.to && "is-back")}
                  />
                ))}
              </svg>
              {drawing.boxes.map((box) => (
                <Box
                  key={box.key}
                  box={box}
                  solid={columns[box.column] === "kind"}
                  deep={columns[box.column] === "holder"}
                  pressed={isPicked(box)}
                  tabbable={tabStops.has(box.key)}
                  onPick={() => pick(box)}
                  onOver={() => setOver(box.aside ? null : box.key)}
                />
              ))}
            </div>
          </div>
          {picked && (
            <Figures
              data={data}
              picks={picks}
              live={live}
              onTable={() => {
                if (!table.current) return;
                table.current.open = true;
                table.current.querySelector("summary")?.focus();
              }}
            />
          )}
        </div>

        <div className="sh-flow-foot">
          <ul aria-label="Types of holder">
            {kinds.map((kind) => (
              <li key={kind}>
                <i data-kind={kind} aria-hidden />
                {kindName(kind)}
              </li>
            ))}
          </ul>
          <p>
            {stakesWord(data.stakes.length)} of 5% or more. Values are estimates: the votes in each notice times the close on{" "}
            {shortDate(data.pricedOn, true)}. {data.asOf && `Notices to ${shortDate(data.asOf, true)}. `}
            {data.unpriced > 0 &&
              `${stakesWord(data.unpriced)} ${data.unpriced === 1 ? "is" : "are"} left out, with no current price for the company.`}
          </p>
        </div>
      </div>
      <StakeTable ref={table} data={data} live={live} />
    </section>
  );
}

function nameOf(data: OwnershipFlowData, column: Column, choice: string | number): string {
  if (column === "kind") return kindName(choice as FlowKind);
  if (column === "holder") return data.holders[Number(choice)]!.name;
  if (column === "industry") return data.industries[Number(choice)]!;
  return data.stakes.find(([, code]) => code === choice)?.[2] ?? String(choice);
}

function Box({
  box,
  solid,
  deep,
  pressed,
  tabbable,
  onPick,
  onOver,
}: {
  box: FlowBox;
  solid: boolean;
  deep: boolean;
  pressed: boolean;
  tabbable: boolean;
  onPick: () => void;
  onOver: () => void;
}) {
  const look = {
    className: cx(
      "sh-flow-box",
      box.inline && "is-line",
      box.aside && "is-aside",
      solid && !box.aside && "is-solid",
      deep && "is-deep",
    ),
    style: { left: box.x, top: box.y, width: box.width, height: box.height } as CSSProperties,
    "data-box": box.key,
    "data-kind": box.lead ?? undefined,
    onPointerEnter: onOver,
    title: box.lines.join(" ") === box.name ? undefined : box.name,
  };
  const words = (
    <>
      {!solid &&
        box.mix.map((part) => (
          <i key={`${part.kind}${part.y}`} data-kind={part.kind} style={{ top: part.y, height: Math.max(part.height, 1) }} aria-hidden />
        ))}
      <span className="sh-flow-name">
        {box.lines.map((line) => (
          <span key={line}>{line}</span>
        ))}
      </span>
      {box.figure && <span className="sh-flow-figure">{box.figure}</span>}
    </>
  );
  // What a column has no room for is several names, so there is nothing to choose.
  if (box.id === REST) return <div {...look}>{words}</div>;
  return (
    <button
      type="button"
      {...look}
      aria-pressed={pressed}
      aria-label={box.aside ? box.name : `${box.name}, ${box.figure}, ${stakesWord(box.stakes)}`}
      tabIndex={tabbable ? 0 : -1}
      onClick={onPick}
      onFocus={onOver}
    >
      {words}
    </button>
  );
}

/** What runs through the names chosen, in figures. */
function Figures({
  data,
  picks,
  live,
  onTable,
}: {
  data: OwnershipFlowData;
  picks: Picks;
  live: readonly FlowStake[];
  onTable: () => void;
}) {
  const holder = picks.holder === undefined ? undefined : data.holders[picks.holder];
  const who = holder?.name ?? (picks.kind && kindName(picks.kind));
  const company = picks.code === undefined ? undefined : nameOf(data, "code", picks.code);
  const where = company ?? (picks.industry === undefined ? undefined : data.industries[picks.industry]);
  const title = who && where ? `${who} in ${where}` : (who ?? where);
  // Of what the holder has declared, or of every stake drawn where no holder is chosen.
  const whole = who && where ? chosen(data, { kind: picks.kind, holder: picks.holder }) : data.stakes;
  const total = sumOf(live);
  const rows = [...live].sort((a, b) => b[5] - a[5]).slice(0, 6);
  return (
    <div className="sh-card sh-flow-side" aria-live="polite">
      <h3>{title}</h3>
      <p>{live.length === whole.length ? stakesWord(live.length) : `${live.length} of ${stakesWord(whole.length)}`}</p>
      <p className="sh-flow-total">{money(total)}</p>
      <p>
        Estimated, {shareOf(total, sumOf(whole))} of {who && where ? "all it has declared" : "the stakes drawn"}
      </p>
      <ul>
        {rows.map(([at, code, name, , pct, value]) => (
          <li key={`${at}${code}`}>
            <span>
              {company ? (
                <TextLink href={institutionHref(data.holders[at]!.slug)!}>{data.holders[at]!.name}</TextLink>
              ) : (
                <TextLink href={registerHref(code)}>{name}</TextLink>
              )}
              {!company && !holder && <small>{data.holders[at]!.name}</small>}
            </span>
            <span>{pct === null ? "" : `${pct.toFixed(2)}%`}</span>
            <b>{money(value)}</b>
          </li>
        ))}
      </ul>
      <div className="sh-flow-acts">
        {live.length > rows.length && (
          <Button size="sm" variant="primary" onClick={onTable}>
            All {stakesWord(live.length)}
          </Button>
        )}
        {picks.code !== undefined ? (
          <ButtonLink size="sm" href={registerHref(picks.code)}>
            Open {picks.code}
          </ButtonLink>
        ) : (
          holder && (
            <ButtonLink size="sm" href={institutionHref(holder.slug)!}>
              Open holder
            </ButtonLink>
          )
        )}
      </div>
    </div>
  );
}

/** The same stakes as rows, with the day of each notice. Drawn when it is opened. */
function StakeTable({
  ref,
  data,
  live,
}: {
  ref: React.Ref<HTMLDetailsElement>;
  data: OwnershipFlowData;
  live: readonly FlowStake[];
}) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const rows = open ? [...live].sort((a, b) => b[5] - a[5]).slice(0, all ? undefined : SHOWN) : [];
  return (
    <details ref={ref} className="sh-disc" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="sh-disc-sum">
        <span className="sh-disc-title">The stakes as a table</span>
        <span className="sh-disc-meta">{stakesWord(live.length)}</span>
        <Icon name="chevron-down" size={18} />
      </summary>
      {open && (
        <div className="sh-disc-body">
          <div className="sh-table-wrap sh-flow-table">
            <table className="sh-table sh-table--compact">
              <caption>
                Each figure is the newest notice we could read. A holder files again only when its stake moves by a point or more, so
                some are old.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Company</th>
                  <th scope="col">Holder</th>
                  <th scope="col" className="is-num">
                    Votes
                  </th>
                  <th scope="col">Notice</th>
                  <th scope="col" className="is-num">
                    Value
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([at, code, name, , pct, value, day]) => (
                  <tr key={`${at}${code}`}>
                    <th scope="row">
                      <TextLink href={registerHref(code)}>{name}</TextLink>
                    </th>
                    <td>{data.holders[at]!.name}</td>
                    <td className="is-num">{pct === null ? "–" : `${pct.toFixed(2)}%`}</td>
                    <td className="is-date">{day ? shortDate(day, true) : "–"}</td>
                    <td className="is-num">{figureOf(value, "value")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!all && live.length > SHOWN && (
            <Button size="sm" onClick={() => setAll(true)}>
              Show all {live.length}
            </Button>
          )}
        </div>
      )}
    </details>
  );
}
