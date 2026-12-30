"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";
import { isPlainLeftClick } from "~/@/lib/utils";
import { longDay } from "~/@/lib/uplift/home-day";
import {
  dayAt,
  dollars,
  overAYear,
  pointAlong,
  shapeOf,
  shortHistory,
  widest,
  type LineShape,
} from "~/@/lib/uplift/home-lines";
import { HOME_PICTURES, pictureFor } from "~/@/lib/uplift/home-pictures";
import type { HomeFacts, HomeRow } from "~/@/lib/uplift/home-shorts";
import { alertHref } from "~/@/lib/stocks/alert-href";
import { cx, fixed, shortDate, signed } from "../format";
import { Delta, Icon, NotComparable } from "../primitives";
import { StockActions } from "../stock/stock-actions";
import { StockLogo } from "../stock-logo";
import { createCursor, useCursor, useTouched, type Cursor } from "./cursor";
import { OpenStock } from "./open-stock";
import { lessMotion, NoLine, RangeLine, Strip } from "./range-line";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const GLIDE = { duration: 460, easing: "cubic-bezier(.22,.8,.24,1)" };
/** How far a finger goes before it is a slide along the line, and not a scroll or a tap. */
const SLIDE_PX = 6;
/** Where a row without a comparable change goes in that order. */
const LAST = -1e9;

export type HomeOrder = "short" | "change";

/** The rows of the ranking, in the order that was picked. */
export function RankingRows({
  rows,
  order,
  period,
  facts,
  busy,
  list,
  places,
}: {
  rows: HomeRow[];
  order: HomeOrder;
  list: RefObject<HTMLOListElement | null>;
  /** Where each row stood when another order was picked. Taken up by the glide. */
  places: RefObject<Map<string, number> | null>;
  /** The period's name, for a screen reader. */
  period: string;
  facts: Record<string, HomeFacts>;
  busy: boolean;
}) {
  const [cursor] = useState(createCursor);
  const [open, setOpen] = useState<string | null>(null);
  /** The coral landscapes load when the list is first touched. */
  const [warm, setWarm] = useState(false);
  const span = useMemo(() => widest(rows), [rows]);
  const dated = useMemo(() => overAYear(rows), [rows]);
  const ordered = useMemo(
    () =>
      order === "short"
        ? rows
        : [...rows].sort((a, b) => (b.change ?? LAST) - (a.change ?? LAST)),
    [rows, order],
  );

  // Rows glide to their new places. One that goes up passes over the others.
  useBrowserLayoutEffect(() => {
    const before = places.current;
    places.current = null;
    if (!before || lessMotion()) return;
    for (const item of [...(list.current?.children ?? [])] as HTMLElement[]) {
      const from = before.get(item.dataset.code ?? "");
      const by = from === undefined ? 0 : from - item.offsetTop;
      if (!by || !item.animate) continue;
      item.style.zIndex = by > 0 ? "2" : "1";
      // A row that has far to go comes in over the last step of the way: sliding the whole of it, the
      // rows covered each other and left the top of the list empty.
      const step = Math.sign(by) * Math.min(Math.abs(by), item.offsetHeight);
      item.animate(
        [
          { translate: `0 ${step}px`, ...(step === by ? {} : { opacity: 0 }) },
          { translate: "0 0", opacity: 1 },
        ],
        GLIDE,
      ).onfinish = () => {
        item.style.zIndex = "";
      };
    }
  }, [order, list, places]);

  const toggle = useCallback((code: string) => setOpen((now) => (now === code ? null : code)), []);
  const touch = () => setWarm(true);
  return (
    <ol
      ref={list}
      className={cx("sh-rk-rows", warm && "is-warm", busy && "is-stale")}
      aria-busy={busy}
      onPointerEnter={touch}
      onPointerDown={touch}
      onFocus={touch}
    >
      {ordered.map((row, place) => (
        <Row
          key={row.code}
          row={row}
          place={place}
          span={span}
          since={shortHistory(row, rows)}
          dated={dated}
          period={period}
          fact={facts[row.code]}
          open={open === row.code}
          onToggle={toggle}
          cursor={cursor}
        />
      ))}
    </ol>
  );
}

const Row = memo(function Row({
  row,
  place,
  span,
  since,
  dated,
  period,
  fact,
  open,
  onToggle,
  cursor,
}: {
  row: HomeRow;
  place: number;
  span: number;
  since?: string;
  /** Whether a day needs its year. */
  dated: boolean;
  period: string;
  fact?: HomeFacts;
  open: boolean;
  onToggle: (code: string) => void;
  cursor: Cursor;
}) {
  const { rank, code, name, pct, change, industry, series } = row;
  const shape = useMemo(() => shapeOf(row, span), [row, span]);
  const touched = useTouched(cursor, code);
  const press = useRef<{ x: number; y: number; slid: boolean } | null>(null);
  const picture = pictureFor(industry);

  const follow = (event: PointerEvent<HTMLElement>) => {
    if (!shape) return;
    const touching = event.pointerType === "touch";
    const from = press.current;
    if (touching) {
      if (!from) return;
      if (!from.slid) {
        const across = Math.abs(event.clientX - from.x);
        if (across <= SLIDE_PX || across <= Math.abs(event.clientY - from.y)) return;
        from.slid = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
    }
    const plot = event.currentTarget.querySelector(".sh-rl-plot")!.getBoundingClientRect();
    const index = pointAlong(row, (event.clientX - plot.left) / (plot.width || 1));
    cursor.set({ code, day: dayAt(row, index), all: !touching });
  };
  const rest = () => cursor.set(null);

  return (
    <li
      data-code={code}
      className={cx("sh-rk-li", open && "is-open", touched && "is-touched")}
    >
      <a
        className="sh-rk-row"
        href={`/shorts/${code}`}
        role="button"
        aria-expanded={open}
        draggable={false}
        aria-label={`${name}, ${code}, rank ${rank}, ${fixed(pct, 2)}% sold short${
          change === null ? "" : `, ${signed(change, 2)} points over ${period}`
        }${shape ? `, high ${fixed(row.high, 2)}%, low ${fixed(row.low, 2)}%` : ""}`}
        onPointerDown={(event) => {
          press.current = { x: event.clientX, y: event.clientY, slid: false };
        }}
        onClick={(event) => {
          // A new tab still gets the stock's page.
          if (!isPlainLeftClick(event)) return;
          event.preventDefault();
          // A slide often ends with no click of its own, so a key's click (0) must not pay for it.
          const slid = event.detail > 0 && press.current?.slid;
          press.current = null;
          if (!slid) onToggle(code);
        }}
        onKeyDown={(event) => {
          if (event.key !== " ") return;
          event.preventDefault();
          onToggle(code);
        }}
      >
        <span className="sh-rk-n sh-num">{rank}</span>
        <StockLogo code={code} size={38} />
        <span className="sh-rk-id">
          <b>{name}</b>
          <span className="sh-rk-sub">
            {code}
            {since ? ` · Since ${longDay(since, dated)}` : industry ? ` · ${industry}` : ""}
          </span>
          {touched && <Day row={row} cursor={cursor} dated={dated} />}
        </span>
        <span
          className="sh-rk-line"
          onPointerMove={follow}
          onPointerUp={(event) => event.pointerType === "touch" && rest()}
          onPointerCancel={() => {
            press.current = null;
            rest();
          }}
          onPointerLeave={rest}
        >
          {shape ? (
            <RangeLine shape={shape} values={series.values} picture={picture} place={place} />
          ) : (
            <NoLine />
          )}
          {shape && <Pointed row={row} shape={shape} cursor={cursor} dated={dated} />}
        </span>
        <Figures row={row} cursor={cursor} />
        <Icon name="chevron-down" size={18} className="sh-rk-chev" />
      </a>
      <Opened row={row} fact={fact} open={open} />
    </li>
  );
});

/*
 * What follows the pointer, each on its own, so that a move along a line draws a few words and a
 * dot in every row and not the rows.
 */

/** A row as it stood on the day that is pointed at. */
function useDay(row: HomeRow, cursor: Cursor) {
  const { point, mine } = useCursor(cursor, row);
  const at = point >= 0 ? row.series.values[point] : undefined;
  return {
    point,
    mine,
    at,
    moved: at === undefined || row.change === null ? row.change : at - row.series.values[0]!,
    day: point >= 0 ? new Date(dayAt(row, point) * 86_400_000).toISOString().slice(0, 10) : "",
  };
}

function Day({ row, cursor, dated }: { row: HomeRow; cursor: Cursor; dated: boolean }) {
  const { day } = useDay(row, cursor);
  return day && <span className="sh-rk-day">{shortDate(day, dated)}</span>;
}

function Pointed({
  row,
  shape,
  cursor,
  dated,
}: {
  row: HomeRow;
  shape: LineShape;
  cursor: Cursor;
  dated: boolean;
}) {
  const { point, mine, at, moved, day } = useDay(row, cursor);
  if (point < 0) return null;
  const left = `${shape.xs[point]}%`;
  return (
    <span className="sh-rl sh-rl--at" aria-hidden>
      <span className="sh-rl-plot">
        <span className="sh-rl-guide" style={{ left }} />
        <span
          className={cx("sh-rl-now", moved && moved > 0 ? "is-up" : moved ? "is-down" : "is-flat")}
          style={{ left, top: `${shape.ys[point]}%` }}
        />
        {mine && (
          <span
            className="sh-rl-say sh-num"
            style={{ left: `clamp(${dated ? 72 : 56}px, ${left}, calc(100% - 10px))` }}
          >
            {shortDate(day, dated)} {fixed(at, 2)}%
          </span>
        )}
      </span>
    </span>
  );
}

function Figures({ row, cursor }: { row: HomeRow; cursor: Cursor }) {
  const { at, moved } = useDay(row, cursor);
  return (
    <>
      <span className="sh-rk-ch">
        {moved === null ? (
          <NotComparable note={row.note ?? "No comparable figure"} />
        ) : (
          <Delta value={moved} unit="" />
        )}
      </span>
      <span className="sh-rk-si sh-num">
        {fixed(at ?? row.pct, 2)}
        <small>%</small>
      </span>
    </>
  );
}

/** What a row opens to: three things its line cannot say, and what to do next. */
function Opened({ row, fact, open }: { row: HomeRow; fact?: HomeFacts; open: boolean }) {
  const [here, setHere] = useState(open);
  if (open && !here) setHere(true);
  if (!here) return null;
  const picture = pictureFor(row.industry);
  const all: (false | { value: string; label: string })[] = [
    fact?.days !== undefined && {
      value: fact.days < 1 ? "Under 1 day" : fact.days < 1.5 ? "1 day" : `${Math.round(fact.days)} days`,
      label: "of normal trading to buy back",
    },
    fact?.dollars !== undefined && { value: dollars(fact.dollars), label: "sold short" },
    fact?.price !== undefined && {
      value: `${signed(fact.price, 0)}%`,
      label: "share price in a month",
    },
  ];
  const figures = all.filter((figure): figure is { value: string; label: string } => !!figure);
  return (
    <div
      className="sh-rk-more"
      data-open={open}
      inert={!open}
      onTransitionEnd={(event) => {
        if (!open && event.target === event.currentTarget) setHere(false);
      }}
    >
      <div className="sh-rk-more-clip">
        <div className="sh-rk-more-in">
          {picture && (
            <span className="sh-rk-more-pic" aria-hidden>
              <Strip lit at={HOME_PICTURES.indexOf(picture) / (HOME_PICTURES.length - 1)} />
            </span>
          )}
          {figures.length > 0 && (
            <dl>
              {figures.map(({ value, label }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="sh-num">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="sh-rk-more-go">
            <OpenStock code={row.code} name={row.name} />
            <StockActions code={row.code} name={row.name} alertHref={alertHref(row.code, row.pct)} />
          </div>
        </div>
      </div>
    </div>
  );
}
