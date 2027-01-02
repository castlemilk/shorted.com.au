"use client";

import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import Link from "next/link";
import { linePath, lineUp, monthStarts, pointAlong } from "~/@/lib/uplift/home-lines";
import { seriesDates, type HomeRow } from "~/@/lib/uplift/home-shorts";
import { cx, fixed, shortDate } from "../format";
import { StockLogo } from "../stock-logo";

const SLIDE_PX = 6;

/**
 * The most shorted company: its figure, and its last three months as one plain line. The high and
 * the low are its scale, so there is no other. A pointer reads any day, and so does a finger that
 * slides along it.
 */
export function LeadTile({
  row,
  whole,
}: {
  row: HomeRow;
  /** Alone in its line of tiles. */
  whole?: boolean;
}) {
  const { code, name, pct, series } = row;
  const { values } = series;
  const [at, setAt] = useState(-1);
  const press = useRef<{ x: number; y: number; slid: boolean } | null>(null);

  const follow = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") {
      const from = press.current;
      if (!from) return;
      if (!from.slid) {
        const across = Math.abs(event.clientX - from.x);
        if (across <= SLIDE_PX || across <= Math.abs(event.clientY - from.y)) return;
        from.slid = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
    }
    const { left, width } = event.currentTarget.querySelector(".sh-at-plot")!.getBoundingClientRect();
    setAt(pointAlong(row, (event.clientX - left) / (width || 1)));
  };
  const rest = () => setAt(-1);

  return (
    <Link
      href={`/shorts/${code}`}
      prefetch={false}
      draggable={false}
      className={cx("sh-at-tile sh-at-lead", whole && "is-whole")}
      aria-label={`${name}, the most shorted company in Australia, ${fixed(pct, 2)}% sold short${
        values.length > 1 ? `, high ${fixed(row.high, 2)}% and low ${fixed(row.low, 2)}% in three months` : ""
      }`}
      onPointerDown={(event) => {
        press.current = { x: event.clientX, y: event.clientY, slid: false };
      }}
      onClick={(event) => {
        // A slide that read the line must not open the page as well.
        if (event.detail > 0 && press.current?.slid) event.preventDefault();
        press.current = null;
      }}
    >
      <div className="sh-at-co">
        <StockLogo code={code} size={52} />
        <div>
          <h2>{name}</h2>
          <small>The most shorted company in Australia</small>
        </div>
      </div>
      <span className="sh-at-fig">
        {fixed(pct, 2)}
        <small>%</small>
      </span>
      {values.length > 1 && (
        <span
          className="sh-at-land"
          aria-hidden
          onPointerMove={follow}
          onPointerLeave={rest}
          onPointerCancel={rest}
          onPointerUp={(event) => event.pointerType === "touch" && rest()}
        >
          <Land row={row} at={at} />
        </span>
      )}
    </Link>
  );
}

function Land({ row, at }: { row: HomeRow; at: number }) {
  const { values, days } = row.series;
  const { xs, ys, high, low } = lineUp(values, days);
  // The fill goes on under the low to the base line, so its edge is the line in the room over that.
  const edge = xs.map((x, index) => `${x}% calc((100% - var(--sink)) * ${Math.round(ys[index]! * 10) / 1000})`);
  const spot = (point: number) => ({ left: `${xs[point]}%`, top: `${ys[point]}%` });
  return (
    <span className="sh-at-draw">
      <span className="sh-at-fill" style={{ clipPath: `polygon(${edge.join(",")},100% 100%,0% 100%)` }} />
      <span className="sh-at-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d={linePath(xs, ys)} />
        </svg>
        {(["high", "low"] as const).map((end) => {
          const point = end === "high" ? high : low;
          return (
            // Its words stand at the end of its rule that is further from the line.
            <b key={end} className={cx(`is-${end}`, xs[point]! >= 50 && "is-left")} style={{ top: `${ys[point]}%` }}>
              {end === "high" ? "High" : "Low"} {fixed(values[point], 2)}%
            </b>
          );
        })}
        <i style={spot(high)} />
        <i style={spot(low)} />
        {at >= 0 && (
          <>
            <s style={{ left: `${xs[at]}%` }} />
            <i className="is-at" style={spot(at)} />
            <b className="is-at" style={{ "--x": `${xs[at]}%` } as CSSProperties}>
              {shortDate(seriesDates(row.series)[at]!)} {fixed(values[at], 2)}%
            </b>
          </>
        )}
      </span>
      <span className="sh-at-months">
        {monthStarts(row.series).map(({ x, name }) => (
          <small key={name} style={{ left: `${x}%` }}>
            {name}
          </small>
        ))}
      </span>
    </span>
  );
}
