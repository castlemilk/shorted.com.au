import { type Point } from "./sampling.js";
export declare const MAX_SPARKLINE_POINTS = 240;
export type SparklinePlacement = "background" | "side" | "inline";
export type SparklineStyle = "line" | "area" | "smooth-area";
/** Geometry for a 240 × 64 viewBox. Keep gaps, extrema and the last observed sample. */
export declare function sparklineLayout(input: readonly Point[], placement?: SparklinePlacement, sparklineStyle?: SparklineStyle): {
    placement: SparklinePlacement;
    points: Point[];
    path: string | null;
    fill: string | null;
    dots: Point[];
    x: (point: Point) => number;
    y: (point: Point) => number;
    start: number;
    end: number;
    min: number;
    max: number;
    sampleCount: number;
    missingCount: number;
    latest: Point | undefined;
    latestValid: Point | undefined;
};
/** Render inside an SVG. The host owns sizing, accessible text and optional event overlays. */
export declare function SparklineMarks({ history, gradientId, className }: {
    history: ReturnType<typeof sparklineLayout>;
    gradientId: string;
    className?: string;
}): import("react").JSX.Element | null;
