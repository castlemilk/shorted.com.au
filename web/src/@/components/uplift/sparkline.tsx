"use client";

import { useState } from "react";
import { cx, fixed, shortDate } from "./format";

interface SparklineProps {
  /** Oldest first. */
  values: readonly number[];
  /** One ISO date per value; the readout names it. */
  dates?: readonly string[];
  width: number;
  height: number;
  label: string;
  unit?: string;
  /** Follow the pointer with a guide and the figure under it. */
  interactive?: boolean;
}

/**
 * A trend line with its low, high and last value marked. Straight segments: at this size a
 * curve looks the same and takes four times the markup, which every row of a
 * server-rendered list would pay for.
 */
export function Sparkline({
  values,
  dates,
  width,
  height,
  label,
  unit = "%",
  interactive,
}: SparklineProps) {
  const [at, setAt] = useState<number | null>(null);
  const last = values.length - 1;
  if (last < 1) {
    return (
      <svg
        className="sh-spark sh-spark--muted"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${label}, not enough data`}
      >
        <line className="sh-spark-none" x1={2} x2={width - 2} y1={height / 2} y2={height / 2} />
      </svg>
    );
  }

  let low = 0;
  let high = 0;
  values.forEach((value, i) => {
    if (value < values[low]!) low = i;
    if (value > values[high]!) high = i;
  });
  const span = values[high]! - values[low]! || 1;
  const x = (i: number) => Number((3 + (i * (width - 6)) / last).toFixed(1));
  const y = (i: number) =>
    Number((4 + (height - 8) * (1 - (values[i]! - values[low]!) / span)).toFixed(1));
  const line = values.map((_, i) => `${i ? "L" : "M"}${x(i)} ${y(i)}`).join("");
  const move = values[last]! - values[0]!;
  const tone = Math.abs(move) < 0.005 ? "muted" : move > 0 ? "loss" : "gain";
  const shown = at !== null && at <= last ? at : null;
  const day = shown === null ? undefined : dates?.[shown];
  const toLeft = shown !== null && x(shown) > width / 2;

  return (
    <svg
      className={cx("sh-spark", `sh-spark--${tone}`, interactive && "sh-spark--live")}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`${label}, low ${fixed(values[low], 2)}${unit}, high ${fixed(values[high], 2)}${unit}, latest ${fixed(values[last], 2)}${unit}`}
      onPointerMove={
        interactive
          ? (event) => {
              const box = event.currentTarget.getBoundingClientRect();
              const share = (event.clientX - box.left) / box.width;
              setAt(Math.max(0, Math.min(last, Math.round(share * last))));
            }
          : undefined
      }
      onPointerLeave={interactive ? () => setAt(null) : undefined}
    >
      <path className="sh-spark-area" d={`${line}V${height}H${x(0)}Z`} />
      <path className="sh-spark-line" d={line} />
      {[high, low].map((i, n) =>
        i === last ? null : (
          <circle key={n} className="sh-spark-mk" cx={x(i)} cy={y(i)} r={2.25} />
        ),
      )}
      <circle className="sh-spark-dot" cx={x(last)} cy={y(last)} r={3} />
      {shown !== null && (
        <>
          <line className="sh-spark-guide" x1={x(shown)} x2={x(shown)} y1={0} y2={height} />
          <circle className="sh-spark-dot" cx={x(shown)} cy={y(shown)} r={3} />
          <text
            className="sh-spark-read"
            x={x(shown) + (toLeft ? -6 : 6)}
            y={10}
            textAnchor={toLeft ? "end" : "start"}
          >
            {day ? `${shortDate(day)}  ` : ""}
            {fixed(values[shown], 2)}
            {unit}
          </text>
        </>
      )}
    </svg>
  );
}
