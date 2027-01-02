"use client";

import { useId, useMemo, useState, type CSSProperties } from "react";
import { DOWN, amount, drawDown, drawStatement, statementHeadline, type DownLayout, type StatementYear } from "~/@/lib/uplift/statement-flow";
import { FlowSwitch } from "../flow/flow-choices";
import { FlowStage, Hatch, PAIR_BELOW, useRuler, useWidth } from "../flow/flow-stage";
import { shortDate } from "../format";
import { Icon } from "../primitives";

const KEY: Readonly<Record<string, string>> = {
  kept: "Kept",
  loss: "Loss",
  way: "On the way to profit",
  spent: "Spent",
  added: "Added from outside sales",
};
/** These stand for a whole, or for the end of it, and wear their colour at full strength. */
const SOLID = new Set(["revenue", "net"]);

/**
 * A year of a company's accounts as one stream: what came in, what each cost took, and what was
 * left. In a year with a loss the loss joins on the left, because it is the part of the costs
 * that nothing that came in paid for.
 */
export function StatementFlow({ company, years }: { company: string; years: readonly StatementYear[] }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [label, setLabel] = useState(years.at(-1)!.label);
  const ruler = useRuler(host);
  const width = useWidth(host);
  const year = years.find((one) => one.label === label) ?? years.at(-1)!;
  const phone = width < PAIR_BELOW;
  // Five columns have no room side by side on a phone: there the steps go down.
  const falling = useMemo(() => (phone ? drawDown(year, { width, ruler }) : null), [phone, year, width, ruler]);
  const drawing = useMemo(() => (falling ? null : drawStatement(year, { width, ruler, pair: phone })), [falling, phone, year, width, ruler]);
  const kinds = Object.keys(KEY).filter((kind) => year.pooled.columns.flat().some((node) => node.kind === kind));

  return (
    <section className="sh-section sh-flow-part" aria-labelledby="flow-title">
      <div className="sh-section-head">
        <div>
          <h2 id="flow-title">{statementHeadline(company, year)}</h2>
          <p className="sh-section-sub">
            {year.profit < 0
              ? "Costs were bigger than what came in, so the loss joins on the left to fill the gap."
              : "One year’s accounts as a single stream: what came in, what each cost took and what was left."}
          </p>
        </div>
        {years.length > 1 && (
          <FlowSwitch label="Financial year" options={years.map((one) => ({ value: one.label, label: one.label }))} value={year.label} onChange={setLabel} />
        )}
      </div>
      <div ref={setHost} className="sh-flow">
        {drawing && (
          <FlowStage
            drawing={drawing}
            titles={[]}
            pair={phone}
            look={({ id, lead }) => ((SOLID.has(id) && lead !== "loss") || lead === "added" ? "solid" : "deep")}
            say={String}
          />
        )}
        {falling && <Falling drawing={falling} />}
        <div className="sh-flow-foot">
          <ul aria-label="Key">
            {kinds.map((kind) => (
              <li key={kind}>
                <i data-kind={kind} aria-hidden />
                {KEY[kind]}
              </li>
            ))}
          </ul>
          <p>
            Year to {shortDate(year.periodEnd, true)}, in {year.currency || "the company’s currency"}. Each cost but tax is the difference
            between two figures the company reports.
          </p>
        </div>
      </div>
      <Lines years={years} />
    </section>
  );
}

function Falling({ drawing }: { drawing: DownLayout }) {
  const id = useId();
  return (
    <div className="sh-flow-down" role="group" aria-label="Flow chart" style={{ height: drawing.height }}>
      <svg width={drawing.width} height={drawing.height} viewBox={`0 0 ${drawing.width} ${drawing.height}`} aria-hidden>
        <defs>
          {drawing.streams.map(({ key, kind, shade, from, to }, index) => (
            <linearGradient key={key} id={`${id}-${index}`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={from} y2={to}>
              <stop offset={0} data-kind={kind} style={{ "--at": `${shade[0]}%` } as CSSProperties} />
              <stop offset={1} data-kind={kind} style={{ "--at": `${shade[1]}%` } as CSSProperties} />
            </linearGradient>
          ))}
        </defs>
        <Hatch id={`${id}-hatch`} />
        {drawing.streams.map(({ key, kind, path }, index) => (
          <path key={key} d={path} fill={`url(#${id}-${kind === "loss" ? "hatch" : index})`} className="sh-flow-stream" />
        ))}
      </svg>
      {drawing.marks.map((mark) => (
        <i key={mark.key} data-kind={mark.kind} style={{ left: mark.x, top: mark.bar, width: mark.thick }} aria-hidden />
      ))}
      {drawing.marks.map((mark) => (
        <div key={mark.key} className="sh-flow-mark" style={{ left: mark.x, top: mark.y, width: mark.width, height: mark.bar - mark.y, padding: `${DOWN.top}px ${DOWN.pad}px` }}>
          <span className="sh-flow-name">
            {mark.lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </span>
          <span>{mark.figure}</span>
        </div>
      ))}
    </div>
  );
}

/** Every year's amounts as rows, each cost with a minus. */
function Lines({ years }: { years: readonly StatementYear[] }) {
  const order = ["revenue", "sales", "running", "other", "interest", "tax", "after", "net"];
  const ids = order.filter((id) => years.some(({ lines }) => lines.some((line) => line.id === id)));
  const lineOf = (year: StatementYear, id: string) => year.lines.find((line) => line.id === id);
  // A row is named for every year in it, so a credit in one year does not name the tax of the others.
  const names: Readonly<Record<string, string>> = { net: "Net profit or loss", after: "After tax items", tax: "Tax" };
  const nameOf = (id: string) => {
    const lines = [...years].reverse().flatMap((year) => lineOf(year, id) ?? []);
    return names[id] ?? (lines.find((line) => line.amount < 0) ?? lines[0]!).name;
  };
  return (
    <details className="sh-disc">
      <summary className="sh-disc-sum">
        <span className="sh-disc-title">The accounts as a table</span>
        <span className="sh-disc-meta">{years.length === 1 ? years[0]!.label : `${years[0]!.label} to ${years.at(-1)!.label}`}</span>
        <Icon name="chevron-down" size={18} />
      </summary>
      <div className="sh-disc-body">
        <div className="sh-table-wrap sh-flow-table">
          <table className="sh-table sh-table--compact">
            <caption>What each line added to the year, or took from it.</caption>
            <thead>
              <tr>
                <th scope="col">Line</th>
                {years.map(({ label }) => (
                  <th key={label} scope="col" className="is-num">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ids.map((id) => (
                <tr key={id}>
                  <th scope="row">{nameOf(id)}</th>
                  {years.map((year) => {
                    const line = lineOf(year, id);
                    return (
                      <td key={year.label} className="is-num">
                        {line ? amount(line.amount, year.currency) : "–"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}
