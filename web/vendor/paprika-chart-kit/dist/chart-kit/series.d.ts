/** Shared interpolation for SVG paths, stat trends and the Chart Browser's time series. */
export declare const seriesCurves: {
    linear: import("d3-shape").CurveFactory;
    monotone: import("d3-shape").CurveFactory;
    step: import("d3-shape").CurveFactory;
};
export type SeriesCurve = keyof typeof seriesCurves;
/** A single observed run in pixel coordinates. Start a new path after each missing value. */
export declare function seriesPath(points: ReadonlyArray<{
    x: number;
    y: number;
}>, curve: SeriesCurve): string;
