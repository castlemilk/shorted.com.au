export type ObservationWindow = {
    start: number;
    end: number;
};
/** A chart-local window: the same shape as a dashboard window, but it never changes a query. */
export type ChartTimeWindow = ObservationWindow;
/** Clamps a candidate into the extent, rounds it to whole milliseconds and rejects a span narrower than the minimum. */
export declare function normalizeTimeWindow(candidate: ChartTimeWindow, extent: ChartTimeWindow, minimumSpan?: number): ChartTimeWindow | null;
export declare function sameTimeWindow(a: ChartTimeWindow, b: ChartTimeWindow): boolean;
/** Converts pointer positions (pixels inside a plot that starts at `left`) into a normalized time window. */
export declare function timeWindowFromPixels(start: number, end: number, left: number, width: number, domain: ChartTimeWindow, minimumSpan?: number): ChartTimeWindow | null;
export declare function formatWindowDuration(milliseconds: number): string;
/** Keyboard step for a window edge: one percent of the extent, never below the minimum span. */
export declare function timeWindowStep(extent: ChartTimeWindow, minimumSpan: number): number;
