"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { nearestDot, placeLabels } from "~/@/lib/uplift/dot-labels";
import type { DislocationRow } from "~/@/lib/valuation/dislocation";
import { niceTicks, tickDecimals } from "../chart/scale";
import { cx, fixed, signed } from "../format";
import { TextLink } from "../primitives";
import { StockLogo } from "../stock-logo";

const TOP = 14;
const BOTTOM = 26;
const LEFT = 46;
const CORNERS = [
  { text: "Shorts down, price up", right: false, low: false },
  { text: "Shorts up, price up", right: true, low: false },
  { text: "Shorts down, price down", right: false, low: true },
  { text: "Shorts up, price down", right: true, low: true },
];

/** Low and high with zero between them and a little air. */
function range(values: readonly number[]): [number, number] {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const air = (high - low || 1) * 0.06;
  return [low - air, high + air];
}

/**
 * The change in short interest over four weeks against a month of share price, a dot for each
 * stock. The dots in `shown` are the ones being looked at; the rest stay as background. The
 * pointer, a finger or the arrow keys read a dot, and what it says is written below.
 */
export function DislocationScatter({
  rows,
  shown,
  marked,
}: {
  /** Largest dislocation first: names go to the first that have room. */
  rows: readonly DislocationRow[];
  shown: ReadonlySet<string>;
  /** Some are left out of `shown`, so the ones in it are coloured. */
  marked: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(Math.round(element.clientWidth)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const height = width > 0 && width < 560 ? 360 : 460;
  const { dots, xTicks, yTicks, x, y } = useMemo(() => {
    const [x0, x1] = range(rows.map((row) => row.shortPctChange4w));
    const [y0, y1] = range(rows.map((row) => row.priceChange1m));
    const most = Math.max(1, ...rows.map((row) => row.shortPct));
    const xAt = (value: number) => LEFT + ((value - x0) / (x1 - x0)) * Math.max(10, width - LEFT - 8);
    const yAt = (value: number) => TOP + (1 - (value - y0) / (y1 - y0)) * (height - TOP - BOTTOM);
    const big = width < 560 ? 9 : 13;
    return {
      x: xAt,
      y: yAt,
      xTicks: niceTicks(x0, x1, width < 560 ? 4 : 7),
      yTicks: niceTicks(y0, y1, 5),
      dots: rows.map((row) => ({
        x: xAt(row.shortPctChange4w),
        y: yAt(row.priceChange1m),
        r: Math.max(3.5, Math.sqrt(row.shortPct / most) * big),
        text: row.stockCode,
      })),
    };
  }, [rows, width, height]);

  // Left to right, so the arrow keys move the way they point.
  const order = useMemo(
    () =>
      rows
        .map((row, index) => ({ index, code: row.stockCode, at: row.shortPctChange4w }))
        .filter(({ code }) => shown.has(code))
        .sort((a, b) => a.at - b.at)
        .map(({ index }) => index),
    [rows, shown],
  );
  const labels = useMemo(() => {
    const wanted = rows.flatMap((row, index) => (shown.has(row.stockCode) ? [index] : []));
    const inside = { left: LEFT, right: width, top: TOP, bottom: height - BOTTOM };
    return placeLabels(dots, wanted, inside, width < 560 ? 8 : 24);
  }, [rows, shown, dots, width, height]);

  if (rows.length === 0) return null;
  // Until one is picked, the reading is the largest dislocation among those shown.
  const read = rows.findIndex((row) =>
    picked === null ? shown.has(row.stockCode) : row.stockCode === picked,
  );
  const row = rows[read] ?? rows[0]!;
  const dot = dots[read] ?? dots[0]!;
  const place = Math.max(0, order.indexOf(read));
  const xDecimals = tickDecimals(xTicks);
  const step = (to: number) => {
    const next = rows[order[Math.max(0, Math.min(order.length - 1, to))] ?? -1];
    if (next) setPicked(next.stockCode);
  };

  const point = (clientX: number, clientY: number, box: DOMRect) => {
    const next = rows[nearestDot(dots, clientX - box.left, clientY - box.top, 40)];
    if (next) setPicked(next.stockCode);
  };

  return (
    <figure className="sh-chart" ref={frame}>
      <div className="sh-chart-axes sh-chart-axes--top">
        <span>Price change, 1 month</span>
        <span className="sh-chart-sizekey" aria-hidden>
          <i />
          <i />
          <i />
          More of it is short
        </span>
      </div>
      <svg
        className="sh-tools-scatter"
        width="100%"
        height={height}
        viewBox={`0 0 ${Math.max(1, width)} ${height}`}
        role="slider"
        tabIndex={0}
        aria-label="Stocks by change in short interest and in price, from the largest fall in shorts to the largest rise"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, order.length - 1)}
        aria-valuenow={place}
        aria-valuetext={`${row.stockCode}, ${row.companyName}: short interest ${signed(row.shortPctChange4w, 2)} percentage points in 4 weeks, price ${signed(row.priceChange1m, 1)}% in a month, ${fixed(row.shortPct, 2)}% short, ${row.quadrantLabel}`}
        onPointerMove={(event) =>
          point(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect())
        }
        onPointerDown={(event) =>
          point(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect())
        }
        onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowUp") step(place + 1);
          else if (event.key === "ArrowLeft" || event.key === "ArrowDown") step(place - 1);
          else if (event.key === "Home") step(0);
          else if (event.key === "End") step(order.length - 1);
          else return;
          event.preventDefault();
        }}
      >
        {width > 0 && (
          <>
            {yTicks.map((tick) => (
              <g key={`y${tick}`}>
                <line
                  className={tick === 0 ? "sh-chart-zero" : "sh-chart-grid"}
                  x1={LEFT}
                  x2={width}
                  y1={y(tick)}
                  y2={y(tick)}
                />
                <text className="sh-chart-tick" x={LEFT - 8} y={y(tick) + 4} textAnchor="end">
                  {signed(tick, 0)}%
                </text>
              </g>
            ))}
            {xTicks.map((tick) => (
              <g key={`x${tick}`}>
                <line
                  className={tick === 0 ? "sh-chart-zero" : "sh-sc-xgrid"}
                  x1={x(tick)}
                  x2={x(tick)}
                  y1={TOP}
                  y2={height - BOTTOM}
                />
                <text className="sh-chart-tick" x={x(tick)} y={height - 8} textAnchor="middle">
                  {signed(tick, xDecimals)}
                </text>
              </g>
            ))}
            {width >= 560 &&
              CORNERS.map(({ text, right, low }) => (
                <text
                  key={text}
                  className="sh-chart-corner"
                  x={right ? width - 6 : LEFT + 6}
                  y={low ? height - BOTTOM - 8 : TOP + 12}
                  textAnchor={right ? "end" : "start"}
                >
                  {text}
                </text>
              ))}
            {rows.map((one, index) => {
              const { x: cx0, y: cy0, r } = dots[index]!;
              const on = shown.has(one.stockCode);
              return (
                <circle
                  key={one.stockCode}
                  className={cx("sh-tools-dot", !on && "is-out", on && marked && "is-marked")}
                  cx={cx0}
                  cy={cy0}
                  r={r}
                />
              );
            })}
            {labels.map((label) => (
              <text
                key={rows[label.dot]!.stockCode}
                className="sh-tools-dotlabel"
                x={label.x}
                y={label.y}
                textAnchor={label.anchor}
              >
                {rows[label.dot]!.stockCode}
              </text>
            ))}
            <circle className="sh-tools-dotring" cx={dot.x} cy={dot.y} r={dot.r + 3} />
          </>
        )}
      </svg>
      <div className="sh-chart-axes sh-chart-axes--x">
        <span>Change in short interest over 4 weeks, percentage points</span>
      </div>
      <figcaption className="sh-tools-reading">
        <StockLogo code={row.stockCode} size={24} key={row.stockCode} />
        <TextLink href={`/shorts/${row.stockCode}`}>
          <span className="sh-num">{row.stockCode}</span> {row.companyName}
        </TextLink>
        <span>
          Shorts, 4 weeks <b className="sh-num">{signed(row.shortPctChange4w, 2)} pp</b>
        </span>
        <span>
          Price, 1 month <b className="sh-num">{signed(row.priceChange1m, 1)}%</b>
        </span>
        <span>
          Short interest <b className="sh-num">{fixed(row.shortPct, 2)}%</b>
        </span>
      </figcaption>
    </figure>
  );
}
