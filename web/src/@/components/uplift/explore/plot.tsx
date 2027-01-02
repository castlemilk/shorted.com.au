"use client";

import { useState, type PointerEvent } from "react";
import { longDay } from "~/@/lib/uplift/home-day";
import { linePath, pointAlong } from "~/@/lib/uplift/home-lines";
import { seriesDates, type HomeRow } from "~/@/lib/uplift/home-shorts";
import { along, dateMarks, scaleOf } from "~/@/lib/uplift/explore";
import { fixed, shortDate } from "../format";

/**
 * One company's line on a pair of axes. Everything is in percent of its box, so the server can
 * draw it before the width of the screen is known.
 */
export function Plot({ series, name }: { series: HomeRow["series"]; name: string }) {
  const { start, days, values } = series;
  const [at, setAt] = useState(-1);
  const last = values.length - 1;
  const length = days[last]! - days[0]!;
  const scale = scaleOf(values, 5);
  const xs = days.map((day) => ((day - days[0]!) / (length || 1)) * 100);
  const ys = values.map((value) => 100 - along(scale, value));
  const dates = seriesDates(series);
  const dated = length > 330;
  const shown = at < 0 ? last : Math.min(at, last);

  const follow = (event: PointerEvent<HTMLElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setAt(pointAlong({ series } as HomeRow, (event.clientX - left) / (width || 1)));
  };
  return (
    <div
      className="sh-ex-plot"
      role="img"
      aria-label={`${name}, from ${fixed(values[0], 2)}% on ${longDay(dates[0]!, true)} to ${fixed(values[last], 2)}% on ${longDay(dates[last]!, true)}`}
    >
      <div
        className="sh-ex-draw"
        onPointerMove={follow}
        onPointerDown={follow}
        onPointerLeave={() => setAt(-1)}
        onPointerCancel={() => setAt(-1)}
      >
        {scale.ticks.map((tick) => (
          <span key={tick} className="sh-ex-level" style={{ bottom: `${along(scale, tick)}%` }}>
            <b>{tick}%</b>
          </span>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d={linePath(xs, ys)} />
        </svg>
        {at >= 0 && (
          <>
            <s style={{ left: `${xs[shown]}%` }} />
            <b className="sh-num" style={{ left: `clamp(${dated ? 84 : 62}px, ${xs[shown]}%, calc(100% - ${dated ? 84 : 62}px))` }}>
              {shortDate(dates[shown]!, dated)} {fixed(values[shown], 2)}%
            </b>
          </>
        )}
        <i style={{ left: `${xs[shown]}%`, top: `${ys[shown]}%` }} />
        {dateMarks(start, length, 4).map(({ at, label }) => (
          <span key={label + at} className="sh-ex-date" style={{ left: `${at}%` }}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
