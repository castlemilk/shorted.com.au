"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  allDates,
  inSpan,
  nearestDate,
  spansFor,
  timeSpan,
  type SpanKey,
  type TimeLine,
} from "~/@/lib/uplift/time-lines";
import { niceTicks, timeTicks } from "../chart/scale";
import { RangePicker } from "../range-picker";

const TOP = 12;
const BOTTOM = 28;
const SPAN_LABEL: Record<SpanKey, string> = { "5y": "5Y", "10y": "10Y", max: "Max" };

const month = new Intl.DateTimeFormat("en-AU", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const day = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Official figures over time: monthly, quarterly and yearly lines on one set of axes, each
 * joined through its own dates. Read with the pointer, a finger or the arrow keys.
 */
export function TimeChart({
  label,
  lines: all,
  format,
  zero,
  height = 280,
}: {
  /** What the chart shows, for a reader who cannot see it. */
  label: string;
  lines: readonly TimeLine[];
  format: (value: number) => string;
  /** Keep zero on the scale. */
  zero?: boolean;
  height?: number;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const [span, setSpan] = useState<SpanKey>("max");
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(Math.round(element.clientWidth)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const spans = useMemo(() => spansFor(all), [all]);
  const lines = useMemo(() => inSpan(all, span), [all, span]);
  const dates = useMemo(() => allDates(lines), [lines]);
  const [from, to] = timeSpan(lines) ?? [0, 1];

  const values = lines.flatMap(({ points }) => points.map(({ value }) => value));
  let low = Math.min(...values, zero ? 0 : Infinity);
  let high = Math.max(...values, zero ? 0 : -Infinity);
  const pad = (high - low) * 0.08 || Math.abs(high) * 0.1 || 1;
  if (!zero || low < 0) low -= pad;
  high += pad;
  const ticks = niceTicks(low, high, 4);

  const left = Math.max(36, ...ticks.map((tick) => format(tick).length * 6.8 + 12));
  const inner = Math.max(10, width - left - 12);
  const x = (t: number) => left + ((t - from) / (to - from || 1)) * inner;
  const y = (value: number) => TOP + (height - TOP - BOTTOM) * (1 - (value - low) / (high - low));
  const color = (index: number) => `var(--chart-${index + 1})`;

  const last = dates.length - 1;
  const read = Math.min(at ?? last, last);
  const when = dates[read] ?? to;
  // A figure every few days, such as an exchange rate, is named by its day.
  const daily = dates.length > 2 && (to - from) / dates.length < 20 * 86_400_000;
  const named = (t: number) => (daily ? day : month).format(t);
  const valueAt = (line: TimeLine, t: number) => line.points.find((point) => point.t === t)?.value;

  return (
    <figure className="sh-chart sh-pl-chart" ref={frame}>
      {spans.length > 0 && (
        <RangePicker
          label={`Time shown: ${label}`}
          options={spans.map((value) => ({ value, label: SPAN_LABEL[value] }))}
          value={span}
          onChange={(next) => {
            setSpan(next);
            setAt(null);
          }}
        />
      )}
      <div className="sh-chart-plot">
        {/* The keyboard reads the chart as it would a slider over the dates. */}
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${Math.max(1, width)} ${height}`}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Math.max(0, last)}
          aria-valuenow={Math.max(0, read)}
          aria-valuetext={[
            named(when),
            ...lines.map((line) => {
              const value = valueAt(line, when);
              return `${line.name} ${value === undefined ? "no figure" : format(value)}`;
            }),
          ].join(", ")}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setAt(
              nearestDate(dates, from + ((event.clientX - box.left - left) / inner) * (to - from)),
            );
          }}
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
              {ticks.map((tick) => (
                <g key={tick}>
                  <line
                    className={tick === 0 ? "sh-chart-zero" : "sh-chart-grid"}
                    x1={left}
                    x2={left + inner}
                    y1={y(tick)}
                    y2={y(tick)}
                  />
                  <text className="sh-chart-tick" x={left - 8} y={y(tick) + 4} textAnchor="end">
                    {format(tick)}
                  </text>
                </g>
              ))}
              {timeTicks(from, to, x, 64).map(({ t, text }) => (
                <text
                  key={t}
                  className="sh-chart-tick"
                  x={x(t)}
                  y={height - 8}
                  textAnchor={
                    x(t) > left + inner - 24 ? "end" : x(t) < left + 16 ? "start" : "middle"
                  }
                >
                  {text}
                </text>
              ))}
              {lines.map(({ name, points }, index) => (
                <path
                  key={name}
                  d={points
                    .map(
                      ({ t, value }, i) =>
                        `${i ? "L" : "M"}${x(t).toFixed(1)} ${y(value).toFixed(1)}`,
                    )
                    .join("")}
                  fill="none"
                  stroke={color(index)}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}
              {at !== null && (
                <line
                  className="sh-chart-cursor"
                  x1={x(when)}
                  x2={x(when)}
                  y1={TOP}
                  y2={height - BOTTOM}
                />
              )}
              {lines.map((line, index) => {
                const point =
                  at === null ? line.points.at(-1) : line.points.find(({ t }) => t === when);
                return (
                  point && (
                    <circle
                      key={line.name}
                      className="sh-chart-end"
                      cx={x(point.t)}
                      cy={y(point.value)}
                      r={4}
                      fill={color(index)}
                    />
                  )
                );
              })}
            </>
          )}
        </svg>
        {at !== null && (
          <div
            className="sh-chart-tip"
            style={x(when) > width * 0.6 ? { right: width - x(when) + 12 } : { left: x(when) + 12 }}
          >
            <div className="sh-chart-tip-date">{named(when)}</div>
            {lines.map((line, index) => {
              const value = valueAt(line, when);
              return (
                <div key={line.name} className="sh-chart-tip-row">
                  <i style={{ background: color(index) }} />
                  <span>{line.name}</span>
                  <b className="sh-num">{value === undefined ? "–" : format(value)}</b>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <figcaption className="sh-chart-legend">
        {lines.map((line, index) => {
          const point = line.points.at(-1);
          return (
            <span key={line.name} className="sh-chart-key">
              <i style={{ background: color(index) }} />
              {line.name}
              {point && (
                <>
                  <b className="sh-num">{format(point.value)}</b>
                  <span>{named(point.t)}</span>
                </>
              )}
            </span>
          );
        })}
      </figcaption>
    </figure>
  );
}
