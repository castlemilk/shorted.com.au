"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { seriesHex, type SeriesPaletteName } from "@paprika/chart-kit";
import { STYLE_LOOKS } from "@paprika/chart-kit/studio";

export type DashboardLookId =
  | "shorted"
  | "editorial"
  | "telemetry-ops"
  | "ocean-glow"
  | "ember-points"
  | "forest-clean";

export interface DashboardChartLookOption {
  id: DashboardLookId;
  label: string;
  summary: string;
  palette?: SeriesPaletteName;
  swatches: readonly [string, string, string];
}

const STORAGE_KEY = "shorted:dashboard-chart-look";

const PAPRIKA_LOOK_OPTIONS: DashboardChartLookOption[] = STYLE_LOOKS.slice(0, 5).map(
  (look) => ({
    id: look.id as DashboardLookId,
    label: look.label,
    summary: look.summary,
    palette: look.patch.palette,
    swatches: [
      seriesHex(0, "dark", look.patch.palette),
      seriesHex(1, "dark", look.patch.palette),
      seriesHex(2, "dark", look.patch.palette),
    ],
  }),
);

export const DASHBOARD_CHART_LOOKS: readonly DashboardChartLookOption[] = [
  {
    id: "shorted",
    label: "Shorted Default",
    summary: "Native Shorted series colours",
    swatches: ["#f59e0b", "#3b82f6", "#ef4444"],
  },
  ...PAPRIKA_LOOK_OPTIONS,
];

export function resolveDashboardSeriesColor(
  lookId: DashboardLookId,
  index: number,
  fallback: string,
): string {
  if (lookId === "shorted") return fallback;
  const look = DASHBOARD_CHART_LOOKS.find((item) => item.id === lookId);
  if (!look?.palette) return fallback;
  return seriesHex(index, "dark", look.palette);
}

interface DashboardChartLookContextValue {
  lookId: DashboardLookId;
  activeLook: DashboardChartLookOption;
  setLookId: (next: DashboardLookId) => void;
  seriesColor: (index: number, fallback: string) => string;
}

const defaultValue: DashboardChartLookContextValue = {
  lookId: "shorted",
  activeLook: DASHBOARD_CHART_LOOKS[0]!,
  setLookId: () => undefined,
  seriesColor: (_index, fallback) => fallback,
};

const DashboardChartLookContext =
  createContext<DashboardChartLookContextValue>(defaultValue);

export function DashboardChartLookProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [lookId, setLookIdState] = useState<DashboardLookId>("shorted");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as DashboardLookId | null;
      if (saved && DASHBOARD_CHART_LOOKS.some((item) => item.id === saved)) {
        setLookIdState(saved);
      }
    } catch {
      // Ignore storage access errors in private browsing / SSR.
    }
  }, []);

  const setLookId = useCallback((next: DashboardLookId) => {
    setLookIdState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const value = useMemo<DashboardChartLookContextValue>(() => {
    const activeLook =
      DASHBOARD_CHART_LOOKS.find((item) => item.id === lookId) ??
      DASHBOARD_CHART_LOOKS[0]!;
    return {
      lookId,
      activeLook,
      setLookId,
      seriesColor: (index, fallback) =>
        resolveDashboardSeriesColor(lookId, index, fallback),
    };
  }, [lookId, setLookId]);

  return (
    <DashboardChartLookContext.Provider value={value}>
      {children}
    </DashboardChartLookContext.Provider>
  );
}

export function useDashboardChartLook(): DashboardChartLookContextValue {
  return useContext(DashboardChartLookContext);
}
