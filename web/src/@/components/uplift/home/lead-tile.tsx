"use client";

import { useState, type PointerEvent } from "react";
import Link from "next/link";
import { linePath, lineUp, pointAlong } from "~/@/lib/uplift/home-lines";
import type { HomePicture } from "~/@/lib/uplift/home-pictures";
import { seriesDates, type HomeRow } from "~/@/lib/uplift/home-shorts";
import { cx, fixed, shortDate } from "../format";
import { StockLogo } from "../stock-logo";
import { MovingPicture } from "./moving-picture";

/** Room over the line for its high, and under it for its low. In pixels, as the words are. */
const OVER = 40;
const UNDER = 64;

/**
 * The most shorted company: its figure, and the line of its last three months, which opens onto
 * its industry's picture or, without one, onto coral.
 */
export function LeadTile({
  row,
  picture,
  whole,
}: {
  row: HomeRow;
  picture: HomePicture | null;
  /** Alone in its line of tiles. */
  whole?: boolean;
}) {
  const { code, name, pct, series } = row;
  const { values } = series;
  const [at, setAt] = useState(-1);
  const follow = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || values.length < 2) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setAt(pointAlong(row, (event.clientX - left) / (width || 1)));
  };
  return (
    <Link
      href={`/shorts/${code}`}
      prefetch={false}
      className={cx("sh-at-tile sh-at-lead", whole && "is-whole")}
      aria-label={`${name}, the most shorted company in Australia, ${fixed(pct, 2)}% sold short${
        values.length > 1 ? `, high ${fixed(row.high, 2)}% and low ${fixed(row.low, 2)}% in three months` : ""
      }`}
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
          onPointerLeave={() => setAt(-1)}
        >
          <Land row={row} picture={picture} at={at} />
        </span>
      )}
    </Link>
  );
}

function Land({ row, picture, at }: { row: HomeRow; picture: HomePicture | null; at: number }) {
  const { values, days } = row.series;
  const { xs, ys, high, low } = lineUp(values, days);
  // The ground goes on to the foot of the tile, so its edge is the line in the room that is left.
  const edge = xs.map(
    (x, index) => `${x}% calc(${OVER}px + (100% - ${OVER + UNDER}px) * ${Math.round(ys[index]! * 10) / 1000})`,
  );
  const spot = (point: number) => ({ left: `clamp(6px, ${xs[point]}%, calc(100% - 6px))`, top: `${ys[point]}%` });
  return (
    <span className="sh-at-draw">
      <span
        className={cx("sh-at-ground", !picture && "is-coral")}
        style={{ clipPath: `polygon(${edge.join(",")},100% 100%,0% 100%)` }}
      >
        {picture && <MovingPicture name={picture} />}
      </span>
      <span className="sh-at-plot" style={{ inset: `${OVER}px 0 ${UNDER}px` }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d={linePath(xs, ys)} />
        </svg>
        <i style={spot(high)} />
        <i style={spot(low)} />
        <b className="is-high" style={{ "--x": `${xs[high]}%`, top: `${ys[high]}%` } as React.CSSProperties}>
          High {fixed(values[high], 2)}%
        </b>
        <b className="is-low" style={{ "--x": `${xs[low]}%`, top: `${ys[low]}%` } as React.CSSProperties}>
          Low {fixed(values[low], 2)}%
        </b>
        {at >= 0 && (
          <>
            <s style={{ left: `${xs[at]}%` }} />
            <i className="is-at" style={spot(at)} />
            <b className="is-at" style={{ "--x": `${xs[at]}%` } as React.CSSProperties}>
              {shortDate(seriesDates(row.series)[at]!)} {fixed(values[at], 2)}%
            </b>
          </>
        )}
      </span>
    </span>
  );
}
