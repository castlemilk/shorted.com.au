"use client";

import { useMemo, type CSSProperties } from "react";
import { along, dateMarks, closeScale, spread, type Company, type Order } from "~/@/lib/uplift/explore";
import { linePath } from "~/@/lib/uplift/home-lines";
import { cx, fixed } from "../format";
import { Mark } from "./mark";
import type { DrawingProps } from "./treemap";
import { useSize } from "./use-size";

const DRAWN = 10;
/** How many take the colour when the order is by change. */
const LED = 3;
const LABEL = { wide: 30, narrow: 25 };
/** Letters that the names' column holds: with room to spare, and beside the card on a smaller screen. */
const LONG = 24;
const MID = 16;
const PHONE = 700;
const DAY = 86_400_000;

type Drawn = Company & { series: NonNullable<Company["series"]> };
const hasLine = (company: Company): company is Drawn => (company.series?.values.length ?? 0) > 1;

/** The first ten of the order, each from where it began to where it is, on one pair of axes. */
export function Lines({
  companies: list,
  order,
  picked,
  whole,
  periodName,
  named,
  onPick,
}: Omit<DrawingProps, "companies" | "only"> & {
  /** Already in order. */
  companies: Company[];
  /** Those that the headline speaks of. */
  named: readonly string[];
}) {
  const [box, { width, height }] = useSize<HTMLDivElement>();
  const ten = useMemo(() => list.filter(hasLine).slice(0, DRAWN), [list]);
  const waiting = !whole && list.slice(0, DRAWN).some((company) => !hasLine(company));
  const { start, length, scale, lines } = useMemo(() => {
    const starts = ten.map(({ series }) => Date.parse(series.start) + series.days[0]! * DAY);
    const ends = ten.map(({ series }) => Date.parse(series.start) + series.days.at(-1)! * DAY);
    const [from, to] = [Math.min(...starts), Math.max(...ends)];
    const length = (to - from) / DAY || 1;
    const scale = closeScale(ten.flatMap(({ high, low }) => [high!, low!]), 5);
    return {
      start: ten.length ? new Date(from).toISOString().slice(0, 10) : "",
      length,
      scale,
      lines: ten.map((company) => {
        const offset = (Date.parse(company.series.start) - from) / DAY;
        return {
          company,
          path: linePath(
            company.series.days.map((day) => Math.round(((day + offset) / length) * 1000) / 10),
            company.series.values.map((value) => 100 - along(scale, value)),
          ),
          end: 100 - along(scale, company.series.values.at(-1)!),
        };
      }),
    };
  }, [ten]);
  const narrow = width < PHONE;
  const places = spread(
    lines.map(({ end }) => (end / 100) * height),
    narrow ? LABEL.narrow : LABEL.wide,
    8,
    Math.max(8, height - 8),
  );
  /** From a name to where its line ends. */
  const from = (end: number, place: number) => Math.round((end / 100) * height - places[place]!);
  const tone = (code: string, place: number) =>
    code === picked ? "is-on" : isLed(code, place, order, named) ? "is-led" : "is-rest";
  if (waiting || ten.length === 0) {
    return (
      <div className="sh-ex-lines is-empty" aria-busy={waiting}>
        {waiting ? <span className="sh-wait" /> : <p>No history to draw for these.</p>}
      </div>
    );
  }
  const stop = ten.some(({ code }) => code === picked) ? picked : ten[0]!.code;
  return (
    <div className="sh-ex-lines" role="group" aria-label={`${ten.length} companies over ${periodName}`} data-marks>
      <div ref={box} className="sh-ex-draw">
        {scale.ticks.map((tick) => (
          <span key={tick} className="sh-ex-level" style={{ bottom: `${along(scale, tick)}%` }} aria-hidden>
            <b>{tick}%</b>
          </span>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {/* The chosen one is drawn last, over the others. */}
          {lines
            .map((line, place) => ({ ...line, tone: tone(line.company.code, place) }))
            .sort((a, b) => WEIGHT[a.tone]! - WEIGHT[b.tone]!)
            .map(({ company, path, tone }) => (
              <path key={company.code} className={tone} d={path} />
            ))}
        </svg>
        {height > 0 &&
          lines.map(({ company, end }, place) => (
            <Mark
              key={company.code}
              company={company}
              className={`sh-ex-end ${tone(company.code, place)}`}
              on={company.code === picked}
              stop={company.code === stop}
              periodName={periodName}
              style={{ top: places[place], "--from": `${from(end, place)}px` } as CSSProperties}
              onPick={onPick}
            >
              <svg className={tone(company.code, place)} aria-hidden>
                <path d={`M6 ${from(end, place)}L24 0`} />
              </svg>
              <i />
              <b>
                {narrow ? (
                  company.code
                ) : (
                  <>
                    <span className={cx(company.name.length > LONG && "is-long", company.name.length > MID && "is-mid")}>{company.name}</span>
                    <span className="is-code">{company.code}</span>
                  </>
                )}
              </b>
              <span className="sh-num">{fixed(company.pct, 2)}%</span>
            </Mark>
          ))}
        {dateMarks(start, length, narrow ? 3 : 6).map(({ at, label }) => (
          <span key={label + at} className="sh-ex-date" style={{ left: `${at}%` }} aria-hidden>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

const WEIGHT: Record<string, number> = { "is-rest": 0, "is-led": 1, "is-on": 2 };
const isLed = (code: string, place: number, order: Order, named: readonly string[]) =>
  order === "short" && named.length > 0 ? named.includes(code) : place < LED;
