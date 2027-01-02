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
const LETTER = 7.6;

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
      // A group too low for its name has its companies all the same.
      const head = group.height > HEAD * 2 ? HEAD : 0;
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
          {head > 0 && <p aria-hidden>{item.name.length * LETTER > width ? item.name.split(" ").at(-1) : item.name}</p>}
          {tiles.map(({ item: company, ...tile }) => {
            const [wide, tall] = [tile.width - GAP, tile.height - GAP];
            const slim = wide < 38;
            const size = slim ? 10 : Math.min(19, Math.max(11, Math.min(wide / 3.4, tall / 1.9)));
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
                {wide > 26 && tall > 16 && (
                  <b>
                    {wide > 96 && tall > 74 && <StockLogo code={company.code} size={24} />}
                    {company.code}
                  </b>
                )}
                {wide > 44 && tall > size * 2 + 16 && (
                  <span className="sh-num">{company.change === null ? "n/c" : signed(company.change, 2)}</span>
                )}
                {wide > 64 && tall > size * 3 + 24 && <span className="sh-num">{tenth(company.pct)}%</span>}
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
