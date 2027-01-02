"use client";

import { useMemo } from "react";
import { along, asked, closeScale, swarm, TOP } from "~/@/lib/uplift/explore";
import { SECTORS } from "~/@/lib/uplift/sectors";
import { tenth } from "../format";
import { Mark } from "./mark";
import type { DrawingProps } from "./treemap";
import { useSize } from "./use-size";

const PHONE = 700;
/** Dot, names' column, and room at the right, in pixels. */
const WIDE = { radius: 17, names: 168, right: 8, least: 40, head: 0 };
const NARROW = { radius: 7, names: 0, right: 34, least: 14, head: 26 };
/** One industry has the whole field, and dots that hold their figure. */
const ALONE = { wide: 34, narrow: 21 };
const TOP_ROOM = 30;
const BETWEEN = 20;

/** Every company where its short position puts it, in a lane for each industry. */
export function Field({ companies, only, order, picked, periodName, onPick }: DrawingProps) {
  const [box, { width }] = useSize<HTMLDivElement>();
  const narrow = width < PHONE;
  const { lanes, scale, place, radius, tall } = useMemo(() => {
    const look = width < PHONE ? NARROW : WIDE;
    const alone = only !== "all";
    const radius = alone ? ALONE[width < PHONE ? "narrow" : "wide"] : look.radius;
    const scale = closeScale(companies.map(({ pct }) => pct), width < PHONE ? 5 : 9);
    const room = width - look.names - radius * 2 - look.right;
    const place = (pct: number) => look.names + radius + (room * along(scale, pct)) / 100;
    let y = TOP_ROOM;
    const lanes = SECTORS.flatMap(({ id, name }) => {
      const members = companies.filter(({ sector }) => sector === id);
      if (members.length === 0 || (alone && id !== only) || width === 0) return [];
      const dots = swarm(members, radius, 3, place);
      const [first, last] = [Math.min(...dots.map(({ y }) => y)) - radius, Math.max(...dots.map(({ y }) => y)) + radius];
      const height = Math.max(last - first, look.least);
      const lane = {
        id,
        name,
        y,
        middle: y + look.head + BETWEEN / 2 + (height - (last - first)) / 2 - first,
        dots,
        top: members.filter(({ rank }) => rank <= TOP).length,
      };
      y += look.head + height + BETWEEN;
      return [lane];
    });
    return { lanes, scale, place, radius, tall: y };
  }, [companies, only, width]);
  const big = only !== "all" && !narrow;
  const stop = picked && lanes.some(({ dots }) => dots.some(({ company }) => company.code === picked)) ? picked : lanes[0]?.dots[0]?.company.code;

  return (
    <div
      ref={box}
      className="sh-ex-field"
      role="group"
      aria-label="The most shorted companies by industry and by percent sold short"
      data-marks
      style={width ? { height: tall } : undefined}
    >
      {width > 0 &&
        scale.ticks.map((tick) => (
          <span key={tick} className="sh-ex-at" style={{ left: place(tick) }} aria-hidden>
            <b>{tick}%</b>
          </span>
        ))}
      {lanes.map(({ id, name, y, middle, dots, top }) => (
        <div key={id} role="group" aria-label={name}>
          <p className="sh-ex-lane" style={{ top: y, ...(narrow ? {} : { paddingTop: middle - y - 18 }) }} aria-hidden>
            <b>{name}</b>
            <small>{top ? `${top} of ${dots.length} in the top ${TOP}` : `${dots.length} ${dots.length === 1 ? "company" : "companies"}`}</small>
          </p>
          {dots.map(({ company, ...dot }, index) => (
            <Mark
              key={company.code}
              company={company}
              className="sh-ex-dot"
              on={company.code === picked}
              stop={company.code === stop}
              dim={!asked(company, only, order)}
              periodName={periodName}
              style={{ left: dot.x - radius, top: middle + dot.y - radius, width: radius * 2, height: radius * 2 }}
              onPick={onPick}
            >
              {(!narrow || only !== "all") && <b>{company.code}</b>}
              {big && <span className="sh-num">{tenth(company.pct)}%</span>}
              {narrow && only === "all" && index === 0 && <b className="is-beside">{company.code}</b>}
            </Mark>
          ))}
        </div>
      ))}
    </div>
  );
}
