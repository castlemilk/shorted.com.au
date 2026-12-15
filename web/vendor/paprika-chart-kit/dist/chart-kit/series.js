import { curveLinear, curveMonotoneX, curveStepAfter, line } from "d3-shape";
/** Shared interpolation for SVG paths, stat trends and the Chart Browser's time series. */
export const seriesCurves = { linear: curveLinear, monotone: curveMonotoneX, step: curveStepAfter };
/** A single observed run in pixel coordinates. Start a new path after each missing value. */
export function seriesPath(points, curve) {
    return line()
        .curve(seriesCurves[curve])
        .x(point => point.x)
        .y(point => point.y)(points) ?? "";
}
