"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, type MouseEvent, type ReactNode } from "react";
import { isPlainLeftClick } from "~/@/lib/utils";
import { along, before, scaleOf, type Company, type Order, type Scale } from "~/@/lib/uplift/explore";
import { longDay } from "~/@/lib/uplift/home-day";
import { shortHistory } from "~/@/lib/uplift/home-lines";
import type { HomeRow } from "~/@/lib/uplift/home-shorts";
import { sectorNamed } from "~/@/lib/uplift/sectors";
import { cx, fixed, signed } from "../format";
import { NotComparable } from "../primitives";
import { StockLogo } from "../stock-logo";
import { Spark } from "./spark";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const GLIDE = { duration: 380, easing: "cubic-bezier(.22,.8,.24,1)" };

export const spoken = ({ name, code, rank, pct, change, note }: Company, periodName: string) =>
  `${name}, ${code}, rank ${rank}, ${fixed(pct, 2)}% sold short, ${
    change === null
      ? `no comparable figure${note ? ` (${note.toLowerCase()})` : ""}`
      : `${signed(change, 2)} points over ${periodName}`
  }`;

/**
 * The companies in order. Each bar is what was sold short when the period began, and what was
 * added or dropped since; beside it is the whole way there as a line.
 */
export function Ladder({
  companies,
  among,
  order,
  picked,
  whole,
  periodName,
  below,
  onPick,
}: {
  companies: Company[];
  /** All that may still come, so that the bars keep their scale as rows are added. */
  among: Company[];
  order: Order;
  picked: string | null;
  whole: boolean;
  periodName: string;
  /** What a narrow screen opens under the chosen row. */
  below: ReactNode;
  onPick: (code: string) => void;
}) {
  const scale = useMemo(() => scaleOf(among.flatMap((company) => [company.pct, before(company) ?? 0]), 4, true), [among]);
  const histories = useMemo(() => among.filter((company): company is Company & HomeRow => !!company.series), [among]);
  const list = useRef<HTMLOListElement>(null);
  const stood = useRef<Map<string, number>>(new Map());

  // A row that is still here goes to its new place, so that another order reads as one.
  useBrowserLayoutEffect(() => {
    const was = stood.current;
    const now = new Map<string, number>();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const item of list.current?.children ?? []) {
      const { offsetTop, dataset } = item as HTMLElement;
      now.set(dataset.code!, offsetTop);
      const from = was.get(dataset.code!);
      if (still || from === undefined || from === offsetTop || !item.animate) continue;
      item.animate([{ translate: `0 ${from - offsetTop}px` }, { translate: "0 0" }], GLIDE);
    }
    stood.current = now;
  }, [order, companies]);

  return (
    <div className="sh-ex-ladder">
      <div className="sh-ex-scale" aria-hidden>
        <span>% of shares sold short</span>
        <span>
          {scale.ticks.map((tick) => (
            <i key={tick} style={{ left: `${along(scale, tick)}%` }}>
              {tick}%
            </i>
          ))}
        </span>
        <span>{periodName.startsWith("the") ? "All years" : periodName}</span>
        <span>Now</span>
        <span>Change</span>
      </div>
      <ol ref={list}>
        {companies.map((company) => (
          <li key={company.code} data-code={company.code} className={cx(company.code === picked && "is-on")}>
            <Row
              company={company}
              scale={scale}
              on={company.code === picked}
              since={company.series && shortHistory(company as Company & HomeRow, histories)}
              whole={whole}
              periodName={periodName}
              onPick={onPick}
            />
            {company.code === picked && below}
          </li>
        ))}
      </ol>
    </div>
  );
}

const Row = memo(function Row({
  company,
  scale,
  on,
  since,
  whole,
  periodName,
  onPick,
}: {
  company: Company;
  scale: Scale;
  on: boolean;
  /** The first report of a company that is newer than the period. */
  since?: string;
  whole: boolean;
  periodName: string;
  onPick: (code: string) => void;
}) {
  const { code, name, rank, pct, change, note, sector } = company;
  return (
    <a
      className="sh-ex-row"
      href={`/shorts/${code}`}
      role="button"
      aria-pressed={on}
      aria-label={spoken(company, periodName)}
      onClick={(event: MouseEvent) => {
        // A new tab still gets the stock's page.
        if (!isPlainLeftClick(event)) return;
        event.preventDefault();
        onPick(code);
      }}
      onKeyDown={(event) => {
        if (event.key !== " ") return;
        event.preventDefault();
        onPick(code);
      }}
    >
      <em className={cx("sh-num", rank > 99 && "is-long")}>{rank}</em>
      <StockLogo code={code} size={40} />
      <span className="sh-ex-name">
        <b title={name}>{name}</b>
        <small>{since ? `Since ${longDay(since, true)}` : sectorNamed(sector).name}</small>
      </span>
      <Bar company={company} scale={scale} />
      <Spark company={company} whole={whole} />
      <strong className="sh-num">{fixed(pct, 2)}</strong>
      <span className={cx("sh-ex-change sh-num", change !== null && change > 0 && "is-up")}>
        {change === null ? <NotComparable note={note ?? "No comparable figure"} /> : signed(change, 2)}
      </span>
    </a>
  );
});

function Bar({ company, scale }: { company: Company; scale: Scale }) {
  const was = before(company);
  const from = along(scale, Math.min(was ?? company.pct, company.pct));
  const to = along(scale, Math.max(was ?? company.pct, company.pct));
  return (
    <span className="sh-ex-bar" aria-hidden>
      {scale.ticks.map((tick) => (
        <i key={tick} style={{ left: `${along(scale, tick)}%` }} />
      ))}
      <b className={cx(was === null && "is-unknown")} style={{ width: `${from}%` }} />
      {to - from > 0.2 && (
        <b className={company.pct > was! ? "is-added" : "is-dropped"} style={{ left: `${from}%`, width: `${to - from}%` }} />
      )}
    </span>
  );
}
