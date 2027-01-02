"use client";

import { useMemo, useState } from "react";
import { holderHref, kindInfo } from "~/@/lib/ownership/kinds";
import { inWords, type FlowBox } from "~/@/lib/uplift/flow-layout";
import {
  REGISTER_COLUMNS,
  REGISTER_TITLES,
  drawRegister,
  isCounted,
  nameIn,
  percent,
  pickIn,
  stakesOf,
  sumOf,
  toneOf,
  type RegisterColumn,
  type RegisterFlowData,
  type RegisterPicks,
} from "~/@/lib/uplift/register-flow";
import { FlowCrumbs, FlowSwitch } from "../flow/flow-choices";
import { FlowStage, PAIR_BELOW, SIDE, SIDE_FROM, useRuler, useWidth } from "../flow/flow-stage";
import { cx, shortDate } from "../format";
import { ButtonLink, TextLink } from "../primitives";

const PAIRS: readonly (readonly [RegisterColumn, RegisterColumn])[] = [
  ["kind", "key"],
  ["key", "move"],
  ["move", "age"],
];
const STEPS = ["Type", "Holder", "Move"].map((label, value) => ({ value, label }));
const stakesWord = (count: number) => `${count} ${count === 1 ? "stake" : "stakes"}`;

/** The sentence over the chart. Where holders report each other's shares, that is the news. */
function headline({ stakes, total }: RegisterFlowData): string {
  const counted = stakes.filter(isCounted).length;
  const all = stakes.length;
  if (counted < all) return `${inWords(all)} holders, but only ${inWords(counted).toLowerCase()} separate ${counted === 1 ? "stake" : "stakes"}`;
  return all === 1 ? `One holder has declared ${percent(total)}` : `${inWords(all)} holders have declared ${percent(total)} between them`;
}

/**
 * Who has told the market they control 5% or more of a company, what they did last, and how old
 * that news is. Each interest is counted once, as in the register's own sum: a holder whose
 * shares another's notice already counts is drawn with a broken edge and no stream.
 */
export function RegisterFlow({
  data,
  short,
  notices,
}: {
  data: RegisterFlowData;
  /** ASIC's reported short position, and its day. */
  short?: { pct: number; asOf: string };
  /** Every notice read for the company, and where they are listed. */
  notices: { total: number; href: string };
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [picks, setPicks] = useState<RegisterPicks>({});
  const [step, setStep] = useState(0);
  const ruler = useRuler(host);
  const width = useWidth(host);
  const pairs = width < PAIR_BELOW;
  const beside = width >= SIDE_FROM;
  const columns: readonly RegisterColumn[] = pairs ? PAIRS[step]! : REGISTER_COLUMNS;
  const drawing = useMemo(
    () => drawRegister(data, picks, { width: beside ? width - SIDE : width, ruler, columns }),
    [data, picks, beside, width, ruler, columns],
  );
  const chosen = REGISTER_COLUMNS.filter((column) => picks[column] !== undefined);
  const live = stakesOf(data, picks);
  const kinds = [...new Set(data.stakes.filter(isCounted).map(({ kind }) => kind))];
  // The key explains only what is drawn.
  const broken = drawing.boxes.filter((box) => box.broken);
  const twice = data.stakes.filter((stake) => !isCounted(stake) && broken.some(({ id, aside }) => aside && id === stake.key));
  const old = broken.some(({ aside }) => !aside);

  const pick = (box: FlowBox) => {
    const column = columns[box.column]!;
    const next = pickIn(data, picks, column, box.id);
    setPicks(next);
    // On a phone a choice moves the pair along, to what that name holds.
    if (pairs && box.column === 0 && step < PAIRS.length - 1 && next[column] !== undefined) setStep(step + 1);
  };

  return (
    <section className="sh-section sh-flow-part" id="flow" aria-labelledby="flow-title">
      <div className="sh-section-head">
        <div>
          <h2 id="flow-title">{headline(data)}</h2>
          <p className="sh-section-sub">
            Everyone whose notice says they control 5% or more of {data.code}, what they did last and how old that notice is. Pick a name and
            the rest steps back.
          </p>
        </div>
      </div>
      <div ref={setHost} className="sh-flow">
        {pairs && <FlowSwitch wide label="Part of the chart" options={STEPS} value={step} onChange={setStep} />}
        <FlowCrumbs
          crumbs={chosen.map((column) => ({
            name: nameIn(data, column, picks[column]!),
            letGo: () => setPicks({ ...picks, [column]: undefined }),
          }))}
          onClear={() => setPicks({})}
        />
        <div className={cx("sh-flow-body", beside && "is-beside")}>
          <div>
            <FlowStage
              drawing={drawing}
              titles={columns.map((column) => REGISTER_TITLES[column])}
              pair={pairs}
              look={(box) => (columns[box.column] === "kind" ? "solid" : columns[box.column] === "key" ? "deep" : undefined)}
              say={stakesWord}
              isPicked={(box) => picks[columns[box.column]!] === box.id}
              onPick={pick}
              onBack={chosen.length > 0 ? () => setPicks({ ...picks, [chosen.at(-1)!]: undefined }) : undefined}
            />
            <div className="sh-flow-foot">
              <ul aria-label="Key">
                {pairs &&
                  kinds.map((kind) => (
                    <li key={kind}>
                      <i data-kind={toneOf(kind)} aria-hidden />
                      {kindInfo(kind).plural}
                    </li>
                  ))}
                {twice.length > 0 && (
                  <li>
                    <i className="is-broken" aria-hidden />
                    Already counted with {new Set(twice.map(({ countedWith }) => countedWith)).size === 1 ? twice[0]!.countedWith : "another holder"}
                  </li>
                )}
                {old && (
                  <li>
                    <i className="is-broken" aria-hidden />
                    Over a year old
                  </li>
                )}
              </ul>
              <p>
                Thickness is the share of votes each notice states. A holder files again only when its stake moves by a point or more.
                {data.asOf && ` Notices to ${shortDate(data.asOf, true)}.`}
              </p>
            </div>
          </div>
          <Figures data={data} picks={picks} live={live} short={short} notices={notices} />
        </div>
      </div>
    </section>
  );
}

/** The sum, and what it is made of: the types, or the holders once something is chosen. */
function Figures({
  data,
  picks,
  live,
  short,
  notices,
}: {
  data: RegisterFlowData;
  picks: RegisterPicks;
  live: ReturnType<typeof stakesOf>;
  short?: { pct: number; asOf: string };
  notices: { total: number; href: string };
}) {
  const names = REGISTER_COLUMNS.flatMap((column) => {
    const id = picks[column];
    // A holder says its type.
    return id === undefined || (column === "kind" && picks.key !== undefined) ? [] : [nameIn(data, column, id)];
  });
  const kinds = [...new Set(live.map(({ kind }) => kind))];
  const sum = (kind: string) => sumOf(live.filter((stake) => stake.kind === kind));
  const lends = live.some(({ kind }) => kind === "bank_broker");
  return (
    <div className="sh-card sh-flow-side" aria-live="polite">
      <h3>{names.length > 0 ? names.join(", ") : data.company}</h3>
      <p>{live.length === 1 ? "1 stake" : `${live.length} separate stakes`} of 5% or more</p>
      <p className="sh-flow-total">{percent(sumOf(live))}</p>
      <p>of votes, each interest counted once</p>
      <ul>
        {names.length === 0
          ? kinds
              .sort((a, b) => sum(b) - sum(a))
              .map((kind) => (
                <li key={kind}>
                  <span>
                    <i data-kind={toneOf(kind)} aria-hidden /> {kindInfo(kind).plural}
                  </span>
                  <span />
                  <b>{percent(sum(kind))}</b>
                </li>
              ))
          : live.map((stake) => {
              const href = holderHref(stake.slug, stake.key);
              return (
                <li key={stake.key}>
                  <span>
                    {href ? <TextLink href={href}>{stake.name}</TextLink> : stake.name}
                    <small>
                      {stake.previous !== null && stake.previous !== stake.pct ? `From ${percent(stake.previous)}, ` : ""}
                      {shortDate(stake.announced, true)}
                    </small>
                  </span>
                  <span />
                  <b>{percent(stake.pct)}</b>
                </li>
              );
            })}
        {names.length === 0 && short && (
          <li>
            <span>
              Sold short<small>{shortDate(short.asOf, true)}</small>
            </span>
            <span />
            <b>{percent(short.pct)}</b>
          </li>
        )}
      </ul>
      {lends && (
        <p className="sh-flow-why">
          Bank stakes are often shares lent to short sellers, or held as security for them. The notices don’t say which, so the chart doesn’t
          link the two.
        </p>
      )}
      {notices.total > 0 && (
        <div className="sh-flow-acts">
          <ButtonLink size="sm" href={notices.href} rel="nofollow">
            {notices.total === 1 ? "The notice" : `All ${notices.total.toLocaleString("en-AU")} notices`}
          </ButtonLink>
        </div>
      )}
    </div>
  );
}
