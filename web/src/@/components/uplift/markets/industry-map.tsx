import Link from "next/link";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { createSlug } from "~/@/lib/industry-slug";
import { TILE_STEPS, industryTiles, type IndustryTile } from "~/@/lib/uplift/markets";
import type { HomeStock } from "~/@/lib/uplift/home-shorts";
import { cx, fixed, signed } from "../format";
import { ChartCard } from "../primitives";
import { squarify } from "../squarify";

const DRAWINGS = [
  { look: "wide", width: 1232, height: 380 },
  { look: "tall", width: 342, height: 560 },
] as const;
const KEY = ["g3", "g2", "g1", "flat", "l1", "l2", "l3"];

/**
 * Industries of the listed stocks as tiles, drawn on the server: nothing to download, and one
 * drawing for each shape of screen.
 */
export function IndustryMap({
  stocks,
  asOf,
  period,
}: {
  stocks: HomeStock[];
  asOf: string;
  /** What the change is over, for example "1 month". */
  period: string;
}) {
  const tiles = industryTiles(stocks);
  return (
    <ChartCard
      id="industry-map"
      title="Where shorts are building"
      sub={`Industries of the ${stocks.length} most shorted stocks`}
      foot={`Source: ASIC short position report for ${asOf}, against ${period} before.`}
    >
      {DRAWINGS.map(({ look, width, height }) => (
        <div
          key={look}
          className={`sh-mk-map sh-mk-map--${look}`}
          role="group"
          aria-label="Industries of the most shorted stocks"
        >
          {squarify(tiles, ({ stocks: count }) => count, { x: 0, y: 0, width, height }).map(
            (tile) => (
              <MapTile
                key={tile.item.name}
                item={tile.item}
                size={{ width: tile.width, height: tile.height }}
                style={{
                  left: `${((tile.x / width) * 100).toFixed(3)}%`,
                  top: `${((tile.y / height) * 100).toFixed(3)}%`,
                  width: `${((tile.width / width) * 100).toFixed(3)}%`,
                  height: `${((tile.height / height) * 100).toFixed(3)}%`,
                }}
              />
            ),
          )}
        </div>
      ))}
      <p className="sh-mk-key">
        Less shorted
        <span aria-hidden>
          {KEY.map((tone) => (
            <i key={tone} data-tone={tone} />
          ))}
        </span>
        More shorted <span className="sh-num">±{TILE_STEPS.join(" / ±")} pp</span>
        <span>
          Size is how many of the {stocks.length} are in the industry, the figure is their average
          short interest, and colour is its average change over {period}.
        </span>
      </p>
    </ChartCard>
  );
}

function MapTile({
  item,
  size: { width, height },
  style,
}: {
  item: IndustryTile;
  size: { width: number; height: number };
  style: React.CSSProperties;
}) {
  const change = item.change === null ? "no comparable change" : `${signed(item.change, 2)} pp`;
  const said = `${item.name}: ${item.stocks} ${item.stocks === 1 ? "stock" : "stocks"}, average ${fixed(item.average, 2)}% short, ${change}`;
  const props = {
    className: cx("sh-mk-tile", width > 180 && height > 150 && "is-big"),
    "data-tone": item.tone,
    title: said,
    style,
  };
  // What fits: a name on two lines and the figure, the change too when there is room.
  const body = width > 58 && height > 40 && (
    <>
      {height > 62 && <b aria-hidden>{item.name}</b>}
      <span aria-hidden>
        <span className="sh-num">{fixed(item.average, 1)}%</span>
        {width > 84 && height > 96 && item.change !== null && change}
      </span>
    </>
  );
  return industryLabel(item.name) && item.name !== "Not classified" ? (
    <Link href={`/industry/${createSlug(item.name)}`} prefetch={false} aria-label={said} {...props}>
      {body}
    </Link>
  ) : (
    <div role="img" aria-label={said} {...props}>
      {body}
    </div>
  );
}
