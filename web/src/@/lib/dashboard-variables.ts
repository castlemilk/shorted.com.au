import { type DashboardVariables, type WidgetConfig } from "~/@/types/dashboard";

export const DASHBOARD_PERIOD_OPTIONS = [
  "1m",
  "3m",
  "6m",
  "1y",
  "2y",
  "max",
] as const;

export type DashboardPeriodOption = (typeof DASHBOARD_PERIOD_OPTIONS)[number];

export const DEFAULT_DASHBOARD_VARIABLES: DashboardVariables = {
  ticker: "",
  sector: "",
  period: "",
};

const VALID_TICKER_RE = /^[A-Z0-9]{3,4}$/;

export function normalizeDashboardVariables(
  input?: Partial<DashboardVariables> | null,
): DashboardVariables {
  const rawTicker = (input?.ticker ?? "").trim().toUpperCase();
  const ticker = VALID_TICKER_RE.test(rawTicker) ? rawTicker : "";
  const sector = (input?.sector ?? "").trim().slice(0, 80);
  const rawPeriod = (input?.period ?? "").trim().toLowerCase();
  const period = (DASHBOARD_PERIOD_OPTIONS as readonly string[]).includes(
    rawPeriod,
  )
    ? rawPeriod
    : "";
  return { ticker, sector, period };
}

export function hasActiveVariables(variables?: DashboardVariables | null): boolean {
  if (!variables) return false;
  return (
    Boolean(variables.ticker) ||
    Boolean(variables.sector) ||
    Boolean(variables.period)
  );
}

/**
 * Replaces `$ticker`, `$sector`, and `$period` tokens inside widget titles or
 * string settings using active dashboard variables.
 */
export function interpolateTemplate(
  template: string,
  variables?: DashboardVariables | null,
): string {
  if (!variables) return template;
  let out = template;
  if (variables.ticker) {
    out = out.replace(/\$ticker\b/gi, variables.ticker);
  }
  if (variables.sector) {
    out = out.replace(/\$sector\b/gi, variables.sector);
  }
  if (variables.period) {
    out = out.replace(/\$period\b/gi, variables.period.toUpperCase());
  }
  return out;
}

/**
 * Resolves a widget's effective runtime config against dashboard-level variables
 * without mutating the persisted template widget.
 *
 * - `$ticker` tokens in `stocks` / `watchlist` arrays are replaced (deduped).
 * - When `variables.period` is active, any widget with a `period` setting adopts it.
 * - When `variables.ticker` is active and a widget explicitly declares `"$ticker"`
 *   or `followDashboardTicker: true`, its primary ticker tracks `$ticker`.
 */
export function resolveWidgetConfig(
  widget: WidgetConfig,
  variables?: DashboardVariables | null,
): WidgetConfig {
  const vars = normalizeDashboardVariables(variables);
  if (!hasActiveVariables(vars)) {
    return widget;
  }

  const nextTitle = interpolateTemplate(widget.title, vars);
  const rawSettings = widget.settings ?? {};
  const nextSettings: Record<string, unknown> = { ...rawSettings };

  // Resolve $ticker inside string arrays (stocks, watchlist)
  for (const arrayKey of ["stocks", "watchlist"] as const) {
    const val = rawSettings[arrayKey];
    if (Array.isArray(val)) {
      const resolved = (val as unknown[])
        .map((item): unknown => {
          if (typeof item !== "string") return item;
          if (/^\$ticker$/i.test(item.trim())) {
            return vars.ticker && vars.ticker.length > 0 ? vars.ticker : item;
          }
          return item;
        })
        .filter((item): item is string => typeof item === "string" && item.length > 0 && !/^\$ticker$/i.test(item));
      if (resolved.length > 0) {
        nextSettings[arrayKey] = Array.from(new Set(resolved));
      }
    }
  }

  // If widget explicitly follows dashboard ticker and has no $ticker token
  if (
    vars.ticker &&
    rawSettings.followDashboardTicker === true &&
    Array.isArray(rawSettings.stocks)
  ) {
    nextSettings.stocks = [vars.ticker];
  }

  // Override period when a global dashboard period is selected
  if (vars.period && typeof rawSettings.period === "string") {
    nextSettings.period = vars.period;
  }

  // Propagate $sector into sector/industry filters when set
  if (vars.sector) {
    if (
      typeof rawSettings.sector === "string" &&
      /^\$sector$/i.test(rawSettings.sector.trim())
    ) {
      nextSettings.sector = vars.sector;
    } else if (rawSettings.followDashboardSector === true) {
      nextSettings.sector = vars.sector;
    }
  }

  return {
    ...widget,
    title: nextTitle,
    settings: nextSettings,
  };
}
