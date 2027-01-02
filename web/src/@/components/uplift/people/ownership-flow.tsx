"use client";

import { useId, useMemo, useRef, useState } from "react";
import { institutionHref, kindInfo, registerHref } from "~/@/lib/ownership/kinds";
import {
  COLUMNS,
  COLUMN_TITLES,
  back,
  choose,
  chosen,
  drawFlow,
  figureOf,
  hasPicks,
  money,
  type Column,
  type Measure,
  type Picks,
} from "~/@/lib/uplift/flow-chart";
import { inWords, type FlowBox } from "~/@/lib/uplift/flow-layout";
import { FLOW_KINDS, type FlowKind, type FlowStake, type OwnershipFlowData } from "~/@/lib/uplift/ownership-flow";
import { FlowCrumbs, FlowSwitch } from "../flow/flow-choices";
import { FlowStage, PAIR_BELOW, SIDE, SIDE_FROM, useRuler, useWidth } from "../flow/flow-stage";
import { cx, shortDate } from "../format";
import { Button, ButtonLink, Icon, TextLink } from "../primitives";

const MEASURES: readonly { value: Measure; label: string }[] = [
  { value: "value", label: "Estimated value" },
  { value: "count", label: "Number of stakes" },
];
const SHOWN = 50;
const PAIRS: readonly (readonly [Column, Column])[] = [
  ["kind", "holder"],
  ["holder", "industry"],
  ["industry", "code"],
];
const STEPS = ["Type", "Holder", "Industry"].map((label, value) => ({ value, label }));

const kindName = (kind: FlowKind) => kindInfo(kind).plural;
const stakesWord = (count: number) => `${count.toLocaleString("en-AU")} ${count === 1 ? "stake" : "stakes"}`;
const sumOf = (stakes: readonly FlowStake[]) => stakes.reduce((sum, stake) => sum + stake[5], 0);
const shareOf = (part: number, whole: number) => {
  const share = whole > 0 ? (part / whole) * 100 : 0;
  return share > 0 && share < 1 ? "under 1%" : `${Math.round(share)}%`;
};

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
  const table = useRef<HTMLDetailsElement>(null);
  const [picks, setPicks] = useState<Picks>({});
  const [measure, setMeasure] = useState<Measure>("value");
  const [step, setStep] = useState(0);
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
    // On a phone a choice moves the pair along, to what that name holds.
    if (pairs && box.column === 0 && step < PAIRS.length - 1 && next[columns[0]!] !== undefined) setStep(step + 1);
  };

  const isPicked = (box: FlowBox) => {
    const column = columns[box.column]!;
    return picks[column] !== undefined && String(picks[column]) === box.id;
  };

  const kinds = FLOW_KINDS.filter((kind) => data.holders.some((one) => one.kind === kind));
  const crumbs = COLUMNS.flatMap((column) => {
    const choice = picks[column];
    if (choice === undefined) return [];
    const without = column === "kind" ? { kind: undefined, holder: undefined } : { [column]: undefined };
    return [{ name: nameOf(data, column, choice), letGo: () => setPicks({ ...picks, ...without }) }];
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
        <FlowSwitch label="Measure" options={MEASURES} value={measure} onChange={setMeasure} />
      </div>

      <div ref={setHost} className="sh-flow">
        {pairs && <FlowSwitch wide label="Part of the chart" options={STEPS} value={step} onChange={setStep} />}
        <FlowCrumbs crumbs={crumbs} onClear={() => setPicks({})} />

        <div className={cx("sh-flow-body", beside && "is-beside")}>
          <div>
            <FlowStage
              drawing={drawing}
              titles={columns.map((column) => COLUMN_TITLES[column])}
              pair={pairs}
              look={(box) => (columns[box.column] === "kind" ? "solid" : columns[box.column] === "holder" ? "deep" : undefined)}
              say={stakesWord}
              isPicked={isPicked}
              onPick={pick}
              onBack={picked ? () => setPicks(back(picks)) : undefined}
            />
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
