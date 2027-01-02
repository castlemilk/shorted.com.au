"use client";

import { useMemo } from "react";
import { asked, depthOf, STEPS, type Company, type Only, type Order } from "~/@/lib/uplift/explore";
import { SECTORS } from "~/@/lib/uplift/sectors";
import { cx, signed, tenth } from "../format";
import { squarify } from "../squarify";
import { StockLogo } from "../stock-logo";
import { Mark } from "./mark";
import { useSize } from "./use-size";

const HEAD = 24;
const GAP = 3;
/** Under this width half the companies are drawn, the rest being too small to press. */
const PHONE = 700;
const PHONE_TILES = 50;
/** An industry's name at 13px, near enough: some letters are half as wide as others. */
const nameWidth = (name: string) =>
  [...name].reduce((sum, letter) => sum + (/[ Iijlrtf]/.test(letter) ? 4.4 : /[mw]/.test(letter) ? 11.6 : 8), 4);
/** How wide words are for the size of their letters: a code in capitals, and a figure. */
const CAPITAL = 0.82;
const DIGIT = 0.58;
/** What a tile keeps clear at its two sides: a code comes closer to them than a figure. */
const SIDES = 10;
const FIGURE_SIDES = 14;

export interface DrawingProps {
  companies: Company[];
  only: Only;
  order: Order;
  picked: string | null;
  whole: boolean;
  periodName: string;
  onPick: (code: string) => void;
}

/**
 * Each company as large as its short position, kept with its own industry. Red is more sold short
 * than when the period began and green is less, deeper the further it went. The sign says it too.
 */
export function Treemap({ companies, only, order, picked, periodName, onPick }: DrawingProps) {
  const [box, { width, height }] = useSize<HTMLDivElement>();
  const groups = useMemo(() => {
    const drawn =
      only !== "all"
        ? companies.filter(({ sector }) => sector === only)
        : width < PHONE
          ? companies.slice(0, PHONE_TILES)
          : companies;
    const weighed = SECTORS.map(({ id, name }) => {
      const members = drawn.filter(({ sector }) => sector === id).sort((a, b) => b.pct - a.pct);
      return { id, name, members, weight: members.reduce((sum, { pct }) => sum + pct, 0) };
    }).sort((a, b) => b.weight - a.weight);
    return squarify(weighed, ({ weight }) => weight, { x: 0, y: 0, width, height }).map((group) => {
      // A group too small for its name has its companies all the same.
      const head = group.height > HEAD * 2 && nameWidth(group.item.name) <= group.width ? HEAD : 0;
      return {
        ...group,
        head,
        tiles: squarify(group.item.members, ({ pct }) => pct, {
          x: 0,
          y: head,
          width: group.width - GAP,
          height: Math.max(0, group.height - head - GAP),
        }),
      };
    });
  }, [companies, only, width, height]);
  const stop = picked ?? groups[0]?.tiles[0]?.item.code;

  return (
    <div ref={box} className="sh-ex-map" role="group" aria-label="The most shorted companies by industry" data-marks>
      {groups.map(({ item, x, y, width, height, head, tiles }) => (
        <div
          key={item.id}
          className="sh-ex-group"
          role="group"
          aria-label={item.name}
          style={{ left: x, top: y, width, height }}
        >
          {head > 0 && <p aria-hidden>{item.name}</p>}
          {tiles.map(({ item: company, ...tile }) => {
            const [wide, tall] = [tile.width - GAP, tile.height - GAP];
            const size = Math.min(19, Math.max(11, Math.min(wide / 3.4, tall / 1.9)));
            const long = company.code.length * size * CAPITAL;
            const slim = long + SIDES > wide;
            const change = company.change === null ? "n/c" : signed(company.change, 2);
            const holds = (text: string) => !slim && text.length * Math.max(11, size * 0.82) * DIGIT + FIGURE_SIDES <= wide;
            return (
              <Mark
                key={company.code}
                company={company}
                className={cx("sh-ex-tile", `is-${depthOf(company)}`, slim && "is-slim")}
                on={company.code === picked}
                stop={company.code === stop}
                dim={!asked(company, only, order)}
                periodName={periodName}
                style={{ left: tile.x, top: tile.y, width: wide, height: tall, fontSize: size }}
                onPick={onPick}
              >
                {(slim ? wide > 15 && tall > long + SIDES : tall > size + 8) && (
                  <b>
                    {wide > 96 && tall > 74 && <StockLogo code={company.code} size={24} />}
                    {company.code}
                  </b>
                )}
                {holds(change) && tall > size * 2 + 16 && <span className="sh-num">{change}</span>}
                {wide > 64 && holds(change) && tall > size * 3 + 24 && <span className="sh-num">{tenth(company.pct)}%</span>}
              </Mark>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const DEPTHS = [-3, -2, -1, 0, 1, 2, 3];
export function TreemapKey({ periodName }: { periodName: string }) {
  return (
    <>
      <span className="sh-ex-depths">
        Dropped
        {DEPTHS.map((depth) => (
          <i key={depth} className={`is-${depth}`} aria-hidden />
        ))}
        Added
      </span>
      <span>
        Colour steps at {STEPS.slice(0, -1).join(", ")} and {STEPS.at(-1)} points over {periodName}
      </span>
    </>
  );
}
