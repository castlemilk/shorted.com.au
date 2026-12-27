import { GROSS_SHORT_FEED_LIVE } from "@/lib/gross-short-feed";
import type { AlertCadence, AlertCondition, AlertScope } from "./alert-model";

/** What the alert builder starts from. Pure, and shared by the current builder and the uplift's. */

function titleCase(value: string): string {
  return value
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

export function industryLabelFromSlug(slug?: string): string {
  return titleCase(slug ?? "") || "Materials";
}

const VALID_ALERT_CONDITIONS: readonly AlertCondition[] = [
  "short-interest-above",
  "short-interest-rises",
  "new-top-ten-entry",
  "director-trade",
  "substantial-holder",
  "capital-raising",
  "gross-short-spike",
  "cash-runway-below",
];

export function parseInitialCondition(
  raw: string | undefined,
  scope: AlertScope,
): AlertCondition {
  // An older link to the alert that cannot fire yet leads to the nearest one that can.
  if (raw === "gross-short-spike" && !GROSS_SHORT_FEED_LIVE) return "short-interest-rises";
  if (raw && (VALID_ALERT_CONDITIONS as readonly string[]).includes(raw)) {
    return raw as AlertCondition;
  }
  return scope === "industry" ? "new-top-ten-entry" : "short-interest-above";
}

interface QuickAlertPreset {
  id: string;
  label: string;
  detail: string;
  scope: AlertScope;
  condition: AlertCondition;
  threshold: string;
  cadence: AlertCadence;
}

const PRESETS: readonly QuickAlertPreset[] = [
  {
    id: "squeeze-surge",
    label: "Squeeze surge (+1.5 pts)",
    detail: "Daily move ≥ +1.5pp on a stock",
    scope: "stock",
    condition: "short-interest-rises",
    threshold: "1.5",
    cadence: "Daily",
  },
  {
    id: "heavy-short",
    label: "Heavily shorted (>10%)",
    detail: "Crosses 10% short interest",
    scope: "stock",
    condition: "short-interest-above",
    threshold: "10",
    cadence: "Daily",
  },
  {
    id: "director-3y",
    label: "Director trade (3Y)",
    detail: "ASX Appendix 3Y buy/sell filed",
    scope: "stock",
    condition: "director-trade",
    threshold: "5",
    cadence: "Daily",
  },
  {
    id: "substantial-604",
    label: "Substantial holder",
    detail: "ASX Form 603/604/605 lodged",
    scope: "stock",
    condition: "substantial-holder",
    threshold: "5",
    cadence: "Daily",
  },
  {
    id: "capital-raising",
    label: "Capital raising",
    detail: "Placement, SPP, entitlement or 3B",
    scope: "stock",
    condition: "capital-raising",
    threshold: "5",
    cadence: "Daily",
  },
  {
    id: "gross-short-t1",
    label: "T+1 Short-Flow (≥1%)",
    detail: "ASX daily gross shorts ≥ 1% of cap",
    scope: "stock",
    condition: "gross-short-spike",
    threshold: "1",
    cadence: "Daily",
  },
  {
    id: "cash-runway-2q",
    label: "Cash runway (≤2 qtrs)",
    detail: "Appendix 4C/5B funding ≤ 2 quarters",
    scope: "stock",
    condition: "cash-runway-below",
    threshold: "2",
    cadence: "Daily",
  },
  {
    id: "sector-top10",
    label: "Sector Top-10 entry",
    detail: "New company in industry top 10",
    scope: "industry",
    condition: "new-top-ten-entry",
    threshold: "5",
    cadence: "Daily",
  },
];

export const QUICK_ALERT_PRESETS = PRESETS.filter(
  ({ condition }) => condition !== "gross-short-spike" || GROSS_SHORT_FEED_LIVE,
);

export function parseInitialCadence(raw: string | undefined): AlertCadence {
  if (raw && raw.toLowerCase() === "weekly") return "Weekly";
  return "Daily";
}
