import type { ReactNode, SVGProps } from "react";

import { cn } from "@/lib/utils";
import {
  resolveSparkInk,
  sparkGeometry,
  sparkLabel,
  type SparkGeometry,
  type SparkInk,
  type SparkMarker,
  type SparklineTone,
} from "./sparkline-geometry";

export type { SparklineTone } from "./sparkline-geometry";

export interface SparklineProps {
  /** The values, oldest first. null is a gap in the line, never an invented point. */
  data: readonly (number | null)[];
  /** What the line is ("BHP short interest, 3 months"). The accessible name starts with it. */
  label: string;
  /** Default 96. */
  width?: number;
  /** Default 28. */
  height?: number;
  /** Default "coral". "trend" colours by the short rule, "trend-price" by the price rule. */
  tone?: SparklineTone;
  /** Fill under the line. Default true. */
  area?: boolean;
  /** Rings on the low and the high (the end dot marks the latest). */
  markers?: boolean;
  /** Write the low and high values beside their rings. Needs `markers`. */
  markerLabels?: boolean;
  className?: string;
}

/** Each ink as stroke and fill classes over the chart tokens. */
export const SPARK_INK: Record<SparkInk, { stroke: string; fill: string }> = {
  coral: { stroke: "stroke-chart-1", fill: "fill-chart-1" },
  info: { stroke: "stroke-info", fill: "fill-info" },
  gain: { stroke: "stroke-gain", fill: "fill-gain" },
  loss: { stroke: "stroke-loss", fill: "fill-loss" },
  muted: { stroke: "stroke-chart-8", fill: "fill-chart-8" },
};

const SVG_CLASS = "block shrink-0 overflow-visible";

/** The dashed rule drawn when there are fewer than two values. */
export function SparklineEmpty({
  label,
  width,
  height,
  className,
}: {
  label: string;
  width: number;
  height: number;
  className?: string;
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={sparkLabel(label, null)}
      data-spark-ink="muted"
      data-spark-empty=""
      className={cn(SVG_CLASS, className)}
    >
      <line
        x1={2}
        x2={width - 2}
        y1={height / 2}
        y2={height / 2}
        strokeDasharray="2 4"
        className="stroke-border-strong [stroke-width:1.5]"
      />
    </svg>
  );
}

/**
 * The drawn marks of a sparkline: area, line, markers and the end dot. Shared
 * by `Sparkline` and `SparklineLive`, so the two never diverge.
 */
export function SparklineMarks({
  geometry,
  ink,
  area = true,
  markers = false,
  markerLabels = false,
}: {
  geometry: SparkGeometry;
  ink: SparkInk;
  area?: boolean;
  markers?: boolean;
  markerLabels?: boolean;
}) {
  const tone = SPARK_INK[ink];
  const { width, height } = geometry;
  return (
    <>
      {area ? <path d={geometry.area} className={cn(tone.fill, "stroke-none opacity-[0.16]")} /> : null}
      <path
        d={geometry.line}
        fill="none"
        strokeLinejoin="round"
        strokeLinecap="round"
        className={cn(tone.stroke, "[stroke-width:1.75]")}
      />
      {geometry.isolated.map((p) => (
        <circle key={`i${p.x}`} cx={p.x} cy={p.y} r={1.25} className={tone.fill} />
      ))}
      {markers
        ? geometry.markers.map((m) => (
            <g key={m.kind}>
              <circle cx={m.x} cy={m.y} r={2.25} className="fill-card stroke-muted-foreground [stroke-width:1.25]" />
              {markerLabels ? <MarkerLabel marker={m} width={width} height={height} /> : null}
            </g>
          ))
        : null}
      <circle cx={geometry.end.x} cy={geometry.end.y} r={markers ? 3 : 2.5} className={tone.fill} />
    </>
  );
}

/**
 * A low or high value written beside its ring: above the high and below the
 * low when there is room, otherwise to the side, so it never sits on the ring.
 */
function MarkerLabel({ marker, width, height }: { marker: SparkMarker; width: number; height: number }) {
  const above = marker.kind === "hi";
  const fits = above ? marker.y - 5 >= 9 : marker.y + 11 <= height - 1;
  const inward = marker.x < width / 2;
  const props = fits
    ? {
        x: Math.min(Math.max(marker.x, 14), width - 14),
        y: above ? marker.y - 5 : marker.y + 11,
        textAnchor: "middle" as const,
      }
    : {
        x: inward ? marker.x + 6 : marker.x - 6,
        y: Math.min(Math.max(marker.y + 3.5, 8), height - 1),
        textAnchor: inward ? ("start" as const) : ("end" as const),
      };
  return (
    <text {...props} className="fill-muted-foreground font-mono text-[10px] font-medium">
      {marker.value.toFixed(1)}
    </text>
  );
}

/** The svg shell both sparklines draw in. */
export function SparklineFrame({
  geometry,
  ink,
  name,
  className,
  children,
  ...svg
}: {
  geometry: SparkGeometry;
  ink: SparkInk;
  name: string;
  className?: string;
  children: ReactNode;
} & Omit<SVGProps<SVGSVGElement>, "children" | "className" | "role">) {
  return (
    <svg
      width={geometry.width}
      height={geometry.height}
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      role="img"
      aria-label={name}
      data-spark-ink={ink}
      className={cn(SVG_CLASS, className)}
      {...svg}
    >
      {children}
    </svg>
  );
}

/**
 * A small trend line. Server-rendered, no hooks, pure SVG. For a pointer
 * readout use `SparklineLive`, which draws the same marks.
 */
export function Sparkline({
  data,
  label,
  width = 96,
  height = 28,
  tone = "coral",
  area = true,
  markers = false,
  markerLabels = false,
  className,
}: SparklineProps) {
  const geometry = sparkGeometry(data, width, height, markers);
  if (!geometry) return <SparklineEmpty label={label} width={width} height={height} className={className} />;
  const ink = resolveSparkInk(tone, data);
  return (
    <SparklineFrame geometry={geometry} ink={ink} name={sparkLabel(label, geometry, markers)} className={className}>
      <SparklineMarks geometry={geometry} ink={ink} area={area} markers={markers} markerLabels={markerLabels} />
    </SparklineFrame>
  );
}
