import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/** @jsxRuntime automatic */
import { area, line } from "d3-shape";
import { boundHistoryPoints, validTimestamp } from "./sampling.js";
import { seriesCurves } from "./series.js";
export const MAX_SPARKLINE_POINTS = 240;
/** Geometry for a 240 × 64 viewBox. Keep gaps, extrema and the last observed sample. */
export function sparklineLayout(input, placement = "side", sparklineStyle = "smooth-area") {
    let start = Infinity, end = -Infinity, min = Infinity, max = -Infinity, sampleCount = 0, missingCount = 0;
    let latest;
    let latestValid;
    for (const point of input) {
        if (!validTimestamp(point.timestamp))
            continue;
        const value = typeof point.value === "number" && Number.isFinite(point.value)
            ? point.value
            : null;
        sampleCount++;
        start = Math.min(start, point.timestamp);
        end = Math.max(end, point.timestamp);
        if (!latest || point.timestamp >= latest.timestamp)
            latest = { timestamp: point.timestamp, value };
        if (value === null) {
            missingCount++;
            continue;
        }
        min = Math.min(min, value);
        max = Math.max(max, value);
        if (!latestValid || point.timestamp >= latestValid.timestamp)
            latestValid = { timestamp: point.timestamp, value };
    }
    const points = boundHistoryPoints(input, MAX_SPARKLINE_POINTS);
    const x = (point) => start === end
        ? 120
        : 1 + ((point.timestamp - start) / (end - start)) * 238;
    const magnitude = Math.max(Math.abs(min), Math.abs(max), 1);
    const isBackground = placement === "background";
    const yBottom = isBackground ? 62 : 58;
    const ySpan = isBackground ? 22 : 50;
    const y = (point) => min === max
        ? isBackground ? 52 : 32
        : yBottom -
            ((point.value / magnitude - min / magnitude) /
                (max / magnitude - min / magnitude)) *
                ySpan;
    const curveFactory = sparklineStyle === "smooth-area" ? seriesCurves.monotone : seriesCurves.linear;
    const path = line()
        .defined((point) => point.value !== null)
        .curve(curveFactory)
        .x(x)
        .y(y)(points);
    const fill = sparklineStyle === "line"
        ? null
        : area()
            .defined((point) => point.value !== null)
            .curve(curveFactory)
            .x(x)
            .y0(64)
            .y1(y)(points);
    const dots = points.filter((point, index) => point.value !== null &&
        ((point.timestamp === latestValid?.timestamp &&
            point.value === latestValid.value) ||
            ((index === 0 || points[index - 1].value === null) &&
                (index === points.length - 1 || points[index + 1].value === null))));
    return {
        placement,
        points,
        path,
        fill,
        dots,
        x,
        y,
        start,
        end,
        min,
        max,
        sampleCount,
        missingCount,
        latest,
        latestValid,
    };
}
/** Render inside an SVG. The host owns sizing, accessible text and optional event overlays. */
export function SparklineMarks({ history, gradientId, className }) {
    if (!history.latestValid)
        return null;
    const { placement } = history;
    return (_jsxs(_Fragment, { children: [_jsx("defs", { children: _jsxs("linearGradient", { id: gradientId, x1: "0", y1: "0", x2: "0", y2: "1", children: [_jsx("stop", { offset: "0%", stopColor: "currentColor", stopOpacity: placement === "background" ? "0.22" : "0.26" }), _jsx("stop", { offset: "100%", stopColor: "currentColor", stopOpacity: placement === "background" ? "0.02" : "0.05" })] }) }), history.fill && (_jsx("path", { "data-stat-area": "", className: className, d: history.fill, fill: `url(#${gradientId})`, stroke: "none" })), _jsx("path", { "data-stat-trend": "", className: className, d: history.path ?? undefined, fill: "none", stroke: "currentColor", strokeWidth: placement === "background" ? "1.6" : "1.8", strokeOpacity: placement === "background" ? "0.58" : "0.88", strokeLinejoin: "round", strokeLinecap: "round", vectorEffect: "non-scaling-stroke" }), history.dots.map((point, index) => (_jsx("path", { d: `M${history.x(point)},${history.y(point)}h0`, fill: "none", stroke: "currentColor", strokeOpacity: "0.9", strokeWidth: "4.5", strokeLinecap: "round", vectorEffect: "non-scaling-stroke", "data-stat-point": "", "data-sample-time": point.timestamp, "data-sample-value": point.value }, `${point.timestamp}-${index}`)))] }));
}
