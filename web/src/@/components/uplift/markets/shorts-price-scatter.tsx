import Link from "next/link";
import { SCATTER_PAD, placeShortsPrice, type ShortsPriceItem } from "~/@/lib/uplift/shorts-price";
import { cx, fixed, signed } from "../format";
import { ChartCard } from "../primitives";

const DRAWINGS = [
  { look: "wide", width: 1180, height: 440 },
  { look: "tall", width: 340, height: 420 },
] as const;

/**
 * Change in short interest against change in price. Drawn on the server, once for each shape
 * of screen; every dot is a link and says its own figures.
 */
export function ShortsPriceScatter({ items, foot }: { items: ShortsPriceItem[]; foot: string }) {
  const marked = items.filter(({ x, y }) => x > 0 && y > 0).length;
  return (
    <ChartCard
      id="shorts-against-price"
      title="Shorting into strength"
      sub={`${marked} of ${items.length} crowded shorts, in coral, where short interest and the share price both rose.`}
      foot={foot}
    >
      <p className="sh-chart-axes sh-chart-axes--top">
        <span>Price change, 1 month</span>
        <span>A bigger dot has more of the company sold short</span>
      </p>
      {DRAWINGS.map(({ look, width, height }) => {
        const { dots, x, y } = placeShortsPrice(items, { width, height });
        const [left, right] = [SCATTER_PAD.left, width - SCATTER_PAD.right];
        const [top, bottom] = [SCATTER_PAD.top, height - SCATTER_PAD.bottom];
        const corners = [
          { text: "Shorting into strength", x: right - 6, y: top + 14, anchor: "end", key: true },
          { text: "Shorts leaving a rise", x: left + 6, y: top + 14, anchor: "start" },
          { text: "Shorts adding to a fall", x: right - 6, y: bottom - 8, anchor: "end" },
          { text: "Shorts leaving a fall", x: left + 6, y: bottom - 8, anchor: "start" },
        ] as const;
        return (
          <svg
            key={look}
            className={`sh-mk-scatter sh-mk-scatter--${look}`}
            viewBox={`0 0 ${width} ${height}`}
            role="group"
            aria-label="Change in short interest over four weeks against price change over one month"
          >
            <rect
              className="sh-chart-wash"
              x={x.at(0)}
              y={top}
              width={right - x.at(0)}
              height={Math.max(0, y.at(0) - top)}
            />
            {y.ticks.map((tick) => (
              <g key={`y${tick}`} aria-hidden>
                <line
                  className={tick === 0 ? "sh-chart-zero" : "sh-chart-grid"}
                  x1={left}
                  x2={right}
                  y1={y.at(tick)}
                  y2={y.at(tick)}
                />
                <text className="sh-chart-tick" x={left - 8} y={y.at(tick) + 4} textAnchor="end">
                  {signed(tick, y.decimals)}%
                </text>
              </g>
            ))}
            {x.ticks.map((tick, index) => (
              <g key={`x${tick}`} aria-hidden>
                <line
                  className={tick === 0 ? "sh-chart-zero" : "sh-chart-grid"}
                  x1={x.at(tick)}
                  x2={x.at(tick)}
                  y1={top}
                  y2={bottom}
                />
                {(look === "wide" || index % 2 === 0) && (
                  <text
                    className="sh-chart-tick"
                    x={x.at(tick)}
                    y={height - 10}
                    textAnchor="middle"
                  >
                    {signed(tick, x.decimals)} pp
                  </text>
                )}
              </g>
            ))}
            {look === "wide" &&
              corners.map((corner) => (
                <text
                  key={corner.text}
                  className={cx("sh-chart-corner", "key" in corner && "is-key")}
                  x={corner.x}
                  y={corner.y}
                  textAnchor={corner.anchor}
                  aria-hidden
                >
                  {corner.text}
                </text>
              ))}
            {dots.map((dot) => {
              const said = `${dot.name} (${dot.code}): shorts ${signed(dot.x, 2)} pp over 4 weeks, price ${signed(dot.y, 1)}% over 1 month, ${fixed(dot.size, 2)}% short`;
              return (
                <Link
                  key={dot.code}
                  href={`/shorts/${dot.code}`}
                  prefetch={false}
                  className={cx("sh-mk-dot", dot.marked && "is-hl")}
                  aria-label={said}
                >
                  <title>{said}</title>
                  <circle cx={dot.cx} cy={dot.cy} r={dot.r} />
                  {dot.label && (
                    <text x={dot.label.x} y={dot.label.y} textAnchor={dot.label.anchor}>
                      {dot.code}
                    </text>
                  )}
                </Link>
              );
            })}
          </svg>
        );
      })}
      <p className="sh-chart-axes sh-chart-axes--x">
        Change in short interest over 4 weeks, percentage points
      </p>
    </ChartCard>
  );
}
