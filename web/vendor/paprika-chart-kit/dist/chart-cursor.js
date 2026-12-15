"use client";
/** @jsxRuntime automatic */
"use client";
import { jsx as _jsx } from "react/jsx-runtime";
import { createContext, useContext, useState, useSyncExternalStore } from "react";
export function createChartCursorStore() {
    let current = null;
    const candidates = new Map();
    const listeners = new Set();
    const notify = () => listeners.forEach(listener => listener());
    return {
        getSnapshot: () => current,
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        publish(source, timestamp, pinned = false) {
            if (!Number.isFinite(timestamp))
                return;
            const candidate = { source, timestamp, pinned };
            candidates.delete(source);
            candidates.set(source, candidate);
            if (current?.pinned && current.source !== source && !pinned)
                return;
            if (current?.source === source && current.timestamp === timestamp && current.pinned === pinned)
                return;
            current = candidate;
            notify();
        },
        clear(source) {
            candidates.delete(source);
            if (current?.source !== source)
                return;
            // Insertion order gives the newest pin priority over newer hover positions.
            let next;
            for (const candidate of candidates.values()) {
                if (candidate.pinned || !next?.pinned)
                    next = candidate;
            }
            current = next ?? null;
            notify();
        },
    };
}
const fallback = { getSnapshot: () => null, subscribe: () => () => { }, publish() { }, clear() { } };
const Context = createContext(fallback);
export function ChartCursorProvider({ children }) {
    const [store] = useState(createChartCursorStore);
    return _jsx(Context.Provider, { value: store, children: children });
}
/** Publishing does not subscribe a tooltip to other charts' pointer movements. */
export function useChartCursorPublisher() { return useContext(Context); }
export function useChartCursor() {
    const store = useContext(Context);
    return useSyncExternalStore(store.subscribe, store.getSnapshot, fallback.getSnapshot);
}
