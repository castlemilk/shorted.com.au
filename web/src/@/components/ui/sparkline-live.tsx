"use client";

import { useState, type PointerEvent } from "react";

import { cn } from "@/lib/utils";
import { formatDay } from "@/lib/format-figures";
import {
  indexAtFraction,
  isPoint,
  resolveSparkInk,
  sparkGeometry,
  sparkLabel,
} from "./sparkline-geometry";
import { SparklineEmpty, SparklineFrame, SparklineMarks, SPARK_INK, type SparklineProps } from "./sparkline";

export interface SparklineLiveProps extends SparklineProps {
  /** ISO dates, one per value, for the readout ("12 Nov  4.21%"). */
  dates?: readonly string[];
  /** Written after the value in the readout. Default "%". */
  unit?: string;
}

/**
 * The same line as `Sparkline`, plus a guide, a dot and a readout that follow
 * the pointer. The readout steps back over a gap to the last value present,
 * so it never reads a value that is not there.
 */
export function SparklineLive({
  data,
  label,
  width = 96,
  height = 28,
  tone = "coral",
  area = true,
  markers = false,
  markerLabels = false,
  dates,
  unit = "%",
  className,
}: SparklineLiveProps) {
  const [hover, setHover] = useState(-1);
  const geometry = sparkGeometry(data, width, height, markers);
  if (!geometry) return <SparklineEmpty label={label} width={width} height={height} className={className} />;
  const ink = resolveSparkInk(tone, data);

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width <= 0) return;
    setHover(indexAtFraction(data, geometry, (event.clientX - box.left) / box.width));
  };

  const value = hover >= 0 ? data[hover] : null;
  let readout = null;
  if (isPoint(value)) {
    const hx = geometry.x(hover);
    const right = hx > width / 2;
    const date = dates?.[hover];
    readout = (
      <g aria-hidden="true" pointerEvents="none">
        <line x1={hx} x2={hx} y1={0} y2={height} strokeDasharray="2 2" className="stroke-border-strong [stroke-width:1]" />
        <circle cx={hx} cy={geometry.y(value)} r={3} className={SPARK_INK[ink].fill} />
        <text
          x={right ? hx - 6 : hx + 6}
          y={10}
          textAnchor={right ? "end" : "start"}
          className="fill-foreground stroke-card font-mono text-[11px] font-medium [paint-order:stroke] [stroke-width:3px]"
        >
          {date ? `${formatDay(date)}\u2002` : ""}
          {value.toFixed(2)}
          {unit}
        </text>
      </g>
    );
  }

  return (
    <SparklineFrame
      geometry={geometry}
      ink={ink}
      name={sparkLabel(label, geometry, markers)}
      className={cn("cursor-crosshair", className)}
      onPointerMove={onPointerMove}
      onPointerDown={onPointerMove}
      onPointerLeave={() => setHover(-1)}
    >
      <SparklineMarks geometry={geometry} ink={ink} area={area} markers={markers} markerLabels={markerLabels} />
      {readout}
    </SparklineFrame>
  );
}
