"use client";
import { useState } from "react";
import { normalizeTimeWindow, sameTimeWindow, timeWindowStep } from "./windows.js";
/**
 * A chart-local window over immutable observations. A new revision or extent starts from the full view, so an old
 * zoom never applies to new data. Undo keeps twelve steps.
 */
export function useChartTimeWindow(extent, revision, minimumSpan) {
    const start = extent?.start ?? null;
    const end = extent?.end ?? null;
    const full = extent ?? { start: 0, end: 1 };
    const belongsHere = (previous) => Object.is(previous.revision, revision) && previous.start === start && previous.end === end;
    const fresh = () => ({ revision, start, end, window: null, history: [] });
    const [state, setState] = useState(fresh);
    const live = belongsHere(state) ? state : fresh();
    const current = live.window ?? full;
    const commit = (candidate) => {
        if (!extent)
            return false;
        const accepted = normalizeTimeWindow(candidate, extent, minimumSpan);
        if (!accepted || sameTimeWindow(accepted, current))
            return false;
        setState((previous) => {
            const base = belongsHere(previous) ? previous : fresh();
            return { revision, start, end, window: accepted, history: [...base.history, base.window ?? full].slice(-12) };
        });
        return true;
    };
    const reset = () => {
        if (extent)
            setState(fresh());
    };
    const undo = () => setState((previous) => {
        if (!belongsHere(previous) || previous.history.length === 0)
            return previous;
        return { ...previous, window: previous.history[previous.history.length - 1], history: previous.history.slice(0, -1) };
    });
    return {
        window: current,
        full,
        zoomed: !sameTimeWindow(current, full),
        canUndo: live.history.length > 0,
        enabled: !!extent && extent.end - extent.start > minimumSpan,
        minimumSpan,
        step: timeWindowStep(full, minimumSpan),
        commit,
        reset,
        undo,
    };
}
