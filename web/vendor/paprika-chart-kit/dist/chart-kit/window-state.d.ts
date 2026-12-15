import { type ChartTimeWindow } from "./windows.js";
export interface ChartWindowState {
    /** The window the chart draws: the full extent unless a zoom is committed for this revision. */
    window: ChartTimeWindow;
    /** The extent the chart can zoom into. */
    full: ChartTimeWindow;
    zoomed: boolean;
    canUndo: boolean;
    /** Whether the extent is wide enough to zoom into at all. */
    enabled: boolean;
    minimumSpan: number;
    /** Keyboard step for a handle: one percent of the extent, never below the minimum span. */
    step: number;
    /** Commits a zoom. Returns false when the window is unchanged, or narrower than the minimum span. */
    commit: (candidate: ChartTimeWindow) => boolean;
    reset: () => void;
    undo: () => void;
}
/**
 * A chart-local window over immutable observations. A new revision or extent starts from the full view, so an old
 * zoom never applies to new data. Undo keeps twelve steps.
 */
export declare function useChartTimeWindow(extent: ChartTimeWindow | null, revision: unknown, minimumSpan: number): ChartWindowState;
