/** The default fill opacity at the top of an area gradient. The gradient fades to transparent at the baseline. */
export declare const DEFAULT_AREA_OPACITY = 0.28;
/** The top opacity of the wash under a lone series that has no authored display. Lighter than an authored area. */
export declare const SINGLE_SERIES_WASH_OPACITY = 0.16;
/**
 * The top fill opacity for an area with no authored fillOpacity. Three or more overlapping, non-stacked fills wash into a
 * muddy block, so they default to a lighter wash. An authored fillOpacity always wins over this default.
 */
export declare function defaultAreaOpacity(seriesCount: number): number;
/**
 * The zero line within the visible domain: zero when the domain includes it, otherwise the plot edge nearest zero. An area
 * closes at zero, so its fade has to meet this line. A domain that excludes zero would fade toward a zero off the plot.
 */
export declare function visibleBaseline(domain: readonly [number, number] | undefined): number;
/**
 * A baseline-anchored area wash. Its opacity peaks at the run's highest and lowest values and reaches zero at `baseline`,
 * the visible zero line (see visibleBaseline). Values above the baseline fade toward it from the top, and values below it
 * fade toward it from the bottom. The fill is a presentation of magnitude only, so it never shifts a value.
 */
export declare function signedAreaGradient(id: string, color: string, values: readonly (number | null)[], opacity?: number, baseline?: number): {
    id: string;
    type: "linear";
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    stops: {
        offset: number;
        color: string;
        opacity: number;
    }[];
};
/** Maps a timestamp into a span of the plot. A degenerate domain sits at the middle of the span. */
export declare function temporalPosition(timestamp: number, start: number, end: number, left: number, right: number): number;
/**
 * Shared horizontal insets, kept when the space permits and shrunk before the plot can invert. Narrow containers keep
 * a nonnegative plot width, and the left gutter never takes more than the container minus eighty pixels (or eight).
 */
export declare function horizontalPlotBounds(width: number, requestedLeft: number, requestedRight: number): {
    left: number;
    right: number;
    plotWidth: number;
};
export declare function gridDashArray(gridStyle?: "solid" | "dashed" | "dotted"): string | undefined;
