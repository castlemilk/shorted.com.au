/** The default fill opacity at the top of an area gradient. The gradient fades to transparent at the baseline. */
export const DEFAULT_AREA_OPACITY = 0.28;
/** The top opacity of the wash under a lone series that has no authored display. Lighter than an authored area. */
export const SINGLE_SERIES_WASH_OPACITY = 0.16;
/**
 * The top fill opacity for an area with no authored fillOpacity. Three or more overlapping, non-stacked fills wash into a
 * muddy block, so they default to a lighter wash. An authored fillOpacity always wins over this default.
 */
export function defaultAreaOpacity(seriesCount) {
    return seriesCount >= 3 ? 0.08 : DEFAULT_AREA_OPACITY;
}
/**
 * The zero line within the visible domain: zero when the domain includes it, otherwise the plot edge nearest zero. An area
 * closes at zero, so its fade has to meet this line. A domain that excludes zero would fade toward a zero off the plot.
 */
export function visibleBaseline(domain) {
    return domain ? Math.min(Math.max(0, domain[0]), domain[1]) : 0;
}
/**
 * A baseline-anchored area wash. Its opacity peaks at the run's highest and lowest values and reaches zero at `baseline`,
 * the visible zero line (see visibleBaseline). Values above the baseline fade toward it from the top, and values below it
 * fade toward it from the bottom. The fill is a presentation of magnitude only, so it never shifts a value.
 */
export function signedAreaGradient(id, color, values, opacity = DEFAULT_AREA_OPACITY, baseline = 0) {
    const finite = values.filter((value) => value !== null && Number.isFinite(value));
    // The path closes at zero, so the gradient spans the run's highest and lowest values together with zero.
    const low = finite.reduce((minimum, value) => Math.min(minimum, value), 0);
    const high = finite.reduce((maximum, value) => Math.max(maximum, value), 0);
    // Offset of the baseline from the top of the gradient: 0 at the highest value, 1 at the lowest.
    const at = high === low ? 1 : Math.min(1, Math.max(0, (high - baseline) / (high - low)));
    // A side of the baseline is filled only where the run has data on it, so the closing zero never sets an edge.
    const top = finite.some(value => value > baseline) ? opacity : 0;
    const bottom = finite.some(value => value < baseline) ? opacity : 0;
    const stops = at >= 1
        ? [{ offset: 0, color, opacity: top }, { offset: 1, color, opacity: 0 }]
        : at <= 0
            ? [{ offset: 0, color, opacity: 0 }, { offset: 1, color, opacity: bottom }]
            : [{ offset: 0, color, opacity: top }, { offset: at, color, opacity: 0 }, { offset: 1, color, opacity: bottom }];
    return { id, type: "linear", x1: 0, y1: 0, x2: 0, y2: 1, stops };
}
/** Maps a timestamp into a span of the plot. A degenerate domain sits at the middle of the span. */
export function temporalPosition(timestamp, start, end, left, right) {
    return end > start ? left + ((timestamp - start) / (end - start)) * (right - left) : (left + right) / 2;
}
/**
 * Shared horizontal insets, kept when the space permits and shrunk before the plot can invert. Narrow containers keep
 * a nonnegative plot width, and the left gutter never takes more than the container minus eighty pixels (or eight).
 */
export function horizontalPlotBounds(width, requestedLeft, requestedRight) {
    const available = Number.isFinite(width) ? Math.max(0, width) : 0;
    const inset = (value) => Number.isFinite(value) ? Math.max(0, value) : 0;
    // Reserve at least one pixel so the plot never collapses into the insets.
    const insetBudget = Math.max(0, available - Math.min(1, available));
    const left = Math.min(inset(requestedLeft), Math.max(8, available - 80), insetBudget);
    const right = Math.min(inset(requestedRight), insetBudget - left);
    return { left, right, plotWidth: available - left - right };
}
export function gridDashArray(gridStyle) {
    if (gridStyle === "dashed")
        return "4 4";
    if (gridStyle === "dotted")
        return "1.5 3";
    return undefined;
}
