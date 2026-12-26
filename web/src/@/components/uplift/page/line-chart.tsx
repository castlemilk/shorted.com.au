"use client";

import { useEffect, useRef, useState } from "react";
import { areaPath, extent, linePath, niceTicks, tickDecimals, timeTicks } from "../chart/scale";
import { shortDate } from "../format";

export interface LineSeries {
  name: string;
  /** One value for each label; null is a gap. */
  values: readonly (number | null)[];
  /** `--chart-1` (coral) to `--chart-8` (grey). By default the order of the series. */
  slot?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  dashed?: boolean;
  /** A soft fill down to zero. For one series only. */
  area?: boolean;
}

const HEIGHT = 260;
const TOP = 14;
const BOTTOM = 28;

/**
 * Lines over time or over steps, for a page's own figures. A stock's price and short interest
 * belong in `StackedChart`. Every value is read with the pointer, a finger or the arrow keys.
 */
export function LineChart({
  label,
  labels,
  series,
  format,
  zero = true,
  marks = [],
}: {
  /** What the chart shows, for a reader who cannot see it. */
  label: string;
  /** ISO dates, or the name of each step. */
  labels: readonly string[];
  series: readonly LineSeries[];
  format: (value: number, decimals: number) => string;
  /** Keep zero on the scale. */
  zero?: boolean;
  /** Level lines, each with its name. */
  marks?: readonly { value: number; label: string }[];
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(Math.round(element.clientWidth)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const last = labels.length - 1;
  const found = extent(series.map(({ values }) => ({ values, range: [0, last] as const })));
  const levels = marks.map(({ value }) => value);
  let low = Math.min(found?.[0] ?? 0, ...levels, zero ? 0 : Infinity);
  let high = Math.max(found?.[1] ?? 1, ...levels, zero ? 0 : -Infinity);
  if (high === low) high = low + 1;
  const ticks = niceTicks(low, high, 4);
  const step = (ticks[1] ?? 1) - (ticks[0] ?? 0);
  if (low < 0 || !zero) low = Math.min(low, Math.floor(low / step) * step);
  high = Math.max(high, Math.ceil(high / step - 1e-9) * step);
  const lines = niceTicks(low, high, 4);
  const decimals = tickDecimals(lines);

  const left = Math.max(40, ...lines.map((tick) => format(tick, decimals).length * 6.8 + 12));
  const inner = Math.max(10, width - left - 12);
  const x = (index: number) => left + (last > 0 ? (index / last) * inner : inner / 2);
  const y = (value: number) =>
    TOP + (HEIGHT - TOP - BOTTOM) * (1 - (value - low) / (high - low || 1));
  const color = (index: number) => `var(--chart-${series[index]?.slot ?? index + 1})`;

  const dated = /^\d{4}-\d{2}-\d{2}$/.test(labels[0] ?? "");
  const time = (index: number) => Date.parse(`${labels[index]}T00:00:00Z`);
  // A label in words can be wider than the usual step, and the first one starts at its point.
  const room = Math.max(72, Math.max(0, ...labels.map((text) => text.length)) * 6.8 * 1.5);
  let every = Math.max(1, Math.ceil(labels.length / Math.max(2, inner / room)));
  if (room > 72) while (every < last && last % every !== 0) every += 1;
  const below = dated
    ? timeTicks(time(0), time(last), (t) => left + ((t - time(0)) / (time(last) - time(0) || 1)) * inner, 64).map(
        ({ t, text }) => ({ text, px: left + ((t - time(0)) / (time(last) - time(0) || 1)) * inner }),
      )
    : labels.flatMap((text, index) => (index % every === 0 ? [{ text, px: x(index) }] : []));
  // The last label is drawn back from the edge, so the one before it may have no room left.
  const end = below.at(-1);
  const prior = below.at(-2);
  if (end && prior && end.px > left + inner - 24 && end.px - prior.px < (end.text.length + prior.text.length / 2) * 6.8 + 10)
    below.splice(-2, 1);

  const read = at ?? last;
  const move = (clientX: number, box: DOMRect) =>
    setAt(Math.max(0, Math.min(last, Math.round(((clientX - box.left - left) / inner) * last))));

  return (
    <figure className="sh-chart" ref={frame}>
      <div className="sh-chart-plot">
        {/* The keyboard reads the chart as it would a slider over the labels. */}
        <svg
          width="100%"
          height={HEIGHT}
          viewBox={`0 0 ${Math.max(1, width)} ${HEIGHT}`}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Math.max(0, last)}
          aria-valuenow={read}
          aria-valuetext={[
            dated ? shortDate(labels[read] ?? "", true) : labels[read],
            ...series.map(({ name, values }) => {
              const value = values[read];
              return `${name} ${value == null ? "no figure" : format(value, 2)}`;
            }),
          ].join(", ")}
          onPointerMove={(event) =>
            move(event.clientX, event.currentTarget.getBoundingClientRect())
          }
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") setAt(Math.max(0, read - 1));
            else if (event.key === "ArrowRight") setAt(Math.min(last, read + 1));
            else return;
            event.preventDefault();
          }}
        >
          {width > 0 && (
            <>
              {lines.map((tick) => (
                <g key={tick}>
                  <line
                    className={tick === 0 ? "sh-chart-zero" : "sh-chart-grid"}
                    x1={left}
                    x2={left + inner}
                    y1={y(tick)}
                    y2={y(tick)}
                  />
                  <text className="sh-chart-tick" x={left - 8} y={y(tick) + 4} textAnchor="end">
                    {format(tick, decimals)}
                  </text>
                </g>
              ))}
              {below.map(({ text, px }) => (
                <text
                  key={`${text}-${px}`}
                  className="sh-chart-tick"
                  x={px}
                  y={HEIGHT - 8}
                  textAnchor={px > left + inner - 24 ? "end" : px < left + 24 ? "start" : "middle"}
                >
                  {text}
                </text>
              ))}
              {marks.map((mark) => (
                <g key={mark.label}>
                  <line
                    className="sh-chart-ref"
                    x1={left}
                    x2={left + inner}
                    y1={y(mark.value)}
                    y2={y(mark.value)}
                  />
                  <text
                    className="sh-chart-reflabel"
                    x={left + 4}
                    y={y(mark.value) - 6}
                    textAnchor="start"
                  >
                    {mark.label}
                  </text>
                </g>
              ))}
              {series.map(({ name, values, area, dashed }, index) => (
                <g key={name}>
                  {area && (
                    <path
                      d={areaPath(values, Math.max(low, 0), [0, last], x, y)}
                      fill={color(index)}
                      opacity={0.14}
                    />
                  )}
                  <path
                    d={linePath(values, [0, last], x, y)}
                    fill="none"
                    stroke={color(index)}
                    strokeWidth={2}
                    strokeDasharray={dashed ? "4 4" : undefined}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </g>
              ))}
              {at !== null && (
                <line
                  className="sh-chart-cursor"
                  x1={x(at)}
                  x2={x(at)}
                  y1={TOP}
                  y2={HEIGHT - BOTTOM}
                />
              )}
              {series.map(({ name, values }, index) => {
                const value = values[read];
                return value == null ? null : (
                  <circle
                    key={name}
                    className="sh-chart-end"
                    cx={x(read)}
                    cy={y(value)}
                    r={4}
                    fill={color(index)}
                  />
                );
              })}
            </>
          )}
        </svg>
        {at !== null && (
          <div
            className="sh-chart-tip"
            style={
              x(at) > width * 0.6 ? { right: width - x(at) + 12 } : { left: x(at) + 12 }
            }
          >
            <div className="sh-chart-tip-date">
              {dated ? shortDate(labels[at] ?? "", true) : labels[at]}
            </div>
            {series.map(({ name, values }, index) => {
              const value = values[at];
              return (
                <div key={name} className="sh-chart-tip-row">
                  <i style={{ background: color(index) }} />
                  <span>{name}</span>
                  <b className="sh-num">{value == null ? "–" : format(value, 2)}</b>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <figcaption className="sh-chart-legend">
        {series.map(({ name, values }, index) => {
          const value = values[last];
          return (
            <span key={name} className="sh-chart-key">
              <i style={{ background: color(index) }} />
              {name}
              {value != null && <b className="sh-num">{format(value, 2)}</b>}
            </span>
          );
        })}
      </figcaption>
    </figure>
  );
}
