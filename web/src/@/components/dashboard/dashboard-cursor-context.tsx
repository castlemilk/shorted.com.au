"use client";

/**
 * Synchronized cross-widget chart cursor store.
 *
 * Delegated directly to `@paprika/chart-kit/react` (`ChartCursorProvider`,
 * `createChartCursorStore`, `useChartCursor`, `useChartCursorPublisher`) so
 * Shorted and Paprika Insights share one `useSyncExternalStore`-backed cursor
 * bus without re-rendering unrelated dashboard widgets on pointer moves.
 */
import {
  ChartCursorProvider,
  createChartCursorStore,
  useChartCursor,
  useChartCursorPublisher,
  type ChartCursor,
} from "@paprika/chart-kit/react";

export type DashboardChartCursor = ChartCursor;
export type DashboardCursorStore = ReturnType<typeof createChartCursorStore>;

export const createDashboardCursorStore = createChartCursorStore;
export const DashboardCursorProvider = ChartCursorProvider;
export const useDashboardCursorPublisher = useChartCursorPublisher;
export const useDashboardCursor = useChartCursor;
