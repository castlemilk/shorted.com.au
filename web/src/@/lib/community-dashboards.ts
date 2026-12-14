import { type DashboardVariables, type WidgetConfig } from "~/@/types/dashboard";

export interface PublishedCommunityDashboard {
  id: string;
  name: string;
  description: string;
  category: string;
  authorAlias: string;
  widgetCount: number;
  variables?: DashboardVariables;
  widgets: WidgetConfig[];
  shareToken: string;
  upvotes: number;
  clones: number;
  publishedAt: string;
}

const ALLOWED_CATEGORIES = new Set(["Market", "Deep Dive", "Sector", "Macro", "Community"]);

export function sanitizeCommunityCategory(raw: unknown): string {
  if (typeof raw === "string" && ALLOWED_CATEGORIES.has(raw.trim())) {
    return raw.trim();
  }
  return "Community";
}

/** Never expose email addresses or full legal names on public community desks. */
export function sanitizeAuthorAlias(name: string | null | undefined): string {
  if (!name) return "Shorted Member";
  const cleaned = name.trim();
  if (!cleaned || cleaned.includes("@")) return "Shorted Member";
  const firstToken = cleaned.split(/\s+/)[0] ?? "";
  const safe = firstToken.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20);
  return safe.length >= 2 ? safe : "Shorted Member";
}
