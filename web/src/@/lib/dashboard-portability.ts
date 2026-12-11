import {
  type DashboardConfig,
  type DashboardVariables,
  type WidgetConfig,
  WidgetType,
} from "~/@/types/dashboard";
import { normalizeDashboardVariables } from "./dashboard-variables";

/**
 * Portable JSON/YAML dashboard document contract (inspired by Paprika's
 * `workspace-transfer.ts`). Strips user-specific metadata (`userId`, Firestore
 * timestamps) so dashboards can be shared, version-controlled, or cloned safely.
 */
export interface PortableDashboardDocument {
  schemaVersion: 2;
  name: string;
  description?: string;
  variables?: DashboardVariables;
  widgets: Array<{
    type: WidgetType;
    title: string;
    description?: string;
    dataSource: WidgetConfig["dataSource"];
    layout: WidgetConfig["layout"];
    settings?: Record<string, unknown>;
  }>;
  exportedAt: string;
}

const VALID_WIDGET_TYPES = new Set<string>(Object.values(WidgetType));
const MAX_IMPORT_BYTES = 256 * 1024;
const MAX_IMPORT_WIDGETS = 32;

export function toPortableDashboard(
  dashboard: Pick<DashboardConfig, "name" | "description" | "variables" | "widgets">,
  exportedAt = new Date().toISOString(),
): PortableDashboardDocument {
  const vars = normalizeDashboardVariables(dashboard.variables);
  const hasVars = Boolean(vars.ticker) || Boolean(vars.sector) || Boolean(vars.period);
  return {
    schemaVersion: 2,
    name: dashboard.name.trim() || "Untitled Dashboard",
    ...(dashboard.description ? { description: dashboard.description.trim() } : {}),
    ...(hasVars ? { variables: vars } : {}),
    widgets: dashboard.widgets.map((w) => ({
      type: w.type,
      title: w.title,
      ...(w.description ? { description: w.description } : {}),
      dataSource: w.dataSource,
      layout: {
        x: w.layout.x,
        y: w.layout.y,
        w: w.layout.w,
        h: w.layout.h,
        ...(w.layout.minW !== undefined ? { minW: w.layout.minW } : {}),
        ...(w.layout.maxW !== undefined ? { maxW: w.layout.maxW } : {}),
        ...(w.layout.minH !== undefined ? { minH: w.layout.minH } : {}),
        ...(w.layout.maxH !== undefined ? { maxH: w.layout.maxH } : {}),
      },
      ...(w.settings ? { settings: w.settings } : {}),
    })),
    exportedAt,
  };
}

export function serializeDashboardJson(
  dashboard: Pick<DashboardConfig, "name" | "description" | "variables" | "widgets">,
): string {
  return JSON.stringify(toPortableDashboard(dashboard), null, 2);
}

/** Lazily loads `js-yaml` so it never enters the `/dashboards` first-load bundle. */
export async function serializeDashboardYaml(
  dashboard: Pick<DashboardConfig, "name" | "description" | "variables" | "widgets">,
): Promise<string> {
  const yaml = await import("js-yaml");
  return yaml.dump(toPortableDashboard(dashboard), {
    noRefs: true,
    lineWidth: 100,
    sortKeys: false,
  });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, num));
}

/**
 * Parses and validates either a v2 (JSON/YAML) or legacy v1 (JSON) dashboard
 * export string into a clean widget + variables structure ready for saving.
 */
export async function parsePortableDashboard(raw: string): Promise<{
  name: string;
  description: string;
  variables?: DashboardVariables;
  widgets: WidgetConfig[];
}> {
  if (!raw || raw.length > MAX_IMPORT_BYTES) {
    throw new Error("Dashboard payload is empty or exceeds the 256 KB limit.");
  }

  let parsed: unknown;
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error("Invalid JSON dashboard format.");
    }
  } else {
    const yaml = await import("js-yaml");
    try {
      parsed = yaml.load(trimmed, { schema: yaml.JSON_SCHEMA });
    } catch {
      throw new Error("Invalid YAML dashboard format.");
    }
  }

  if (!isPlainObject(parsed)) {
    throw new Error("Dashboard document must be an object.");
  }

  const name =
    typeof parsed.name === "string" && parsed.name.trim().length > 0
      ? parsed.name.trim().slice(0, 100)
      : "";
  if (!name) {
    throw new Error("Dashboard document requires a non-empty `name`.");
  }

  if (!Array.isArray(parsed.widgets) || parsed.widgets.length === 0) {
    throw new Error("Dashboard document must include at least one widget.");
  }
  if (parsed.widgets.length > MAX_IMPORT_WIDGETS) {
    throw new Error(`Dashboard cannot exceed ${MAX_IMPORT_WIDGETS} widgets.`);
  }

  const widgets: WidgetConfig[] = parsed.widgets.map((entry, idx) => {
    if (!isPlainObject(entry)) {
      throw new Error(`Widget #${idx + 1} must be an object.`);
    }
    const type = typeof entry.type === "string" ? entry.type : "";
    if (!VALID_WIDGET_TYPES.has(type)) {
      throw new Error(`Widget #${idx + 1} has unsupported type "${type}".`);
    }
    const title =
      typeof entry.title === "string" && entry.title.trim()
        ? entry.title.trim().slice(0, 100)
        : type;
    const rawLayout = isPlainObject(entry.layout) ? entry.layout : {};
    const rawDataSource = isPlainObject(entry.dataSource) ? entry.dataSource : {};
    const endpoint =
      typeof rawDataSource.endpoint === "string" && rawDataSource.endpoint.startsWith("/")
        ? rawDataSource.endpoint
        : "/api/shorts/top";

    return {
      id: `imported-${idx + 1}-${Date.now()}`,
      type: type as WidgetType,
      title,
      ...(typeof entry.description === "string" ? { description: entry.description.slice(0, 240) } : {}),
      dataSource: {
        endpoint,
        refreshInterval: clampInt(rawDataSource.refreshInterval, 300, 60, 86400),
      },
      layout: {
        x: clampInt(rawLayout.x, 0, 0, 11),
        y: clampInt(rawLayout.y, idx * 8, 0, 200),
        w: clampInt(rawLayout.w, 6, 2, 12),
        h: clampInt(rawLayout.h, 10, 3, 40),
        minW: clampInt(rawLayout.minW, 3, 2, 12),
        minH: clampInt(rawLayout.minH, 4, 3, 40),
      },
      settings: isPlainObject(entry.settings) ? entry.settings : {},
    };
  });

  const variables = isPlainObject(parsed.variables)
    ? normalizeDashboardVariables(parsed.variables as Partial<DashboardVariables>)
    : undefined;

  return {
    name,
    description:
      typeof parsed.description === "string"
        ? parsed.description.trim().slice(0, 300)
        : "",
    ...(variables &&
    (Boolean(variables.ticker) || Boolean(variables.sector) || Boolean(variables.period))
      ? { variables }
      : {}),
    widgets,
  };
}
