"use client";

import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

/**
 * Synchronized cross-widget chart cursor store.
 *
 * Adapted from Paprika Insights' `chart-cursor.tsx` pattern: uses
 * `useSyncExternalStore` so publishing pointer moves from one chart never
 * re-renders unrelated dashboard widgets (tables, treemaps, news) that do not
 * subscribe via {@link useDashboardCursor}.
 */
export interface DashboardChartCursor {
  source: string;
  timestamp: number;
  pinned: boolean;
}

export interface DashboardCursorStore {
  getSnapshot: () => DashboardChartCursor | null;
  subscribe: (listener: () => void) => () => void;
  publish: (source: string, timestamp: number, pinned?: boolean) => void;
  clear: (source: string) => void;
}

export function createDashboardCursorStore(): DashboardCursorStore {
  let current: DashboardChartCursor | null = null;
  const candidates = new Map<string, DashboardChartCursor>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  return {
    getSnapshot: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(source: string, timestamp: number, pinned = false) {
      if (!Number.isFinite(timestamp)) return;
      const candidate: DashboardChartCursor = { source, timestamp, pinned };
      candidates.delete(source);
      candidates.set(source, candidate);
      if (current?.pinned && current.source !== source && !pinned) return;
      if (
        current?.source === source &&
        current.timestamp === timestamp &&
        current.pinned === pinned
      ) {
        return;
      }
      current = candidate;
      notify();
    },
    clear(source: string) {
      candidates.delete(source);
      if (current?.source !== source) return;
      const remaining = [...candidates.values()];
      let next: DashboardChartCursor | null = null;
      for (let i = remaining.length - 1; i >= 0; i--) {
        if (remaining[i]?.pinned) {
          next = remaining[i]!;
          break;
        }
      }
      current = next ?? remaining[remaining.length - 1] ?? null;
      notify();
    },
  };
}

const noop = (): void => undefined;

const noopStore: DashboardCursorStore = {
  getSnapshot: () => null,
  subscribe: () => noop,
  publish: noop,
  clear: noop,
};

const DashboardCursorContext = createContext<DashboardCursorStore>(noopStore);

export function DashboardCursorProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [store] = useState(createDashboardCursorStore);
  return (
    <DashboardCursorContext.Provider value={store}>
      {children}
    </DashboardCursorContext.Provider>
  );
}

/** Publishing does not subscribe the caller to other charts' pointer movements. */
export function useDashboardCursorPublisher(): DashboardCursorStore {
  return useContext(DashboardCursorContext);
}

/** Subscribe to synchronized cursor readings across charts in the same dashboard. */
export function useDashboardCursor(): DashboardChartCursor | null {
  const store = useContext(DashboardCursorContext);
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    noopStore.getSnapshot,
  );
}
