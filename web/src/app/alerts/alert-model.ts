// Alert view types and copy for /alerts. Pure on purpose: no React and no
// generated protobuf, so server actions, client components and tests can all
// import it. Protobuf enums are mapped to these strings in
// app/actions/alert-mapping.ts, on the server, before anything reaches a
// client bundle (compliance.tsx shows what a _pb import in a client module
// does to the static build).

export type AlertScope = "industry" | "stock";
export type AlertCondition =
  | "short-interest-above"
  | "short-interest-rises"
  | "new-top-ten-entry"
  | "director-trade"
  | "substantial-holder"
  | "capital-raising"
  | "gross-short-spike"
  | "cash-runway-below";
export type AlertCadence = "Daily" | "Weekly";
export type AlertStatus = "active" | "paused";

/** Whether the condition takes a numeric threshold (%, pts, or quarters). */
export function conditionUsesThreshold(condition: AlertCondition): boolean {
  return (
    condition === "short-interest-above" ||
    condition === "short-interest-rises" ||
    condition === "gross-short-spike" ||
    condition === "cash-runway-below"
  );
}

/** Delivery state of one alert event's email. `null` on the wire means unknown. */
export type AlertDeliveryState =
  | "pending"
  | "sent"
  | "failed"
  | "skipped-unentitled"
  | "skipped-no-email"
  | "skipped-paused";

export interface AlertMonitorSpec {
  scope: AlertScope;
  target: string;
  condition: AlertCondition;
  /** Percentage points for above and rises; null for top-ten entry. */
  threshold: number | null;
  cadence: AlertCadence;
}

export interface AlertMonitorView extends AlertMonitorSpec {
  id: string;
  status: AlertStatus;
  createdAt: string | null;
  /** YYYY-MM-DD of the newest event, or null when the monitor has never fired. */
  lastEventReportDate: string | null;
  lastDeliveryState: AlertDeliveryState | null;
  lastEventAt: string | null;
}

export interface AlertEventCompanyView {
  productCode: string;
  companyName: string;
  latestPercent: number;
  previousPercent: number | null;
  changePoints: number | null;
  /** 1-based rank in the industry's top ten at the report date; 0 means not ranked. */
  rank: number;
  /** Rank at the previous reading; 0 means not ranked. */
  previousRank: number;
  /** Concise summary of an Appendix 3Y director trade or Form 603/604/605 notice, when applicable. */
  filingSummary?: string | null;
}

export interface AlertEventView extends AlertMonitorSpec {
  id: string;
  monitorId: string;
  /** YYYY-MM-DD */
  reportDate: string;
  /** YYYY-MM-DD */
  comparedToDate: string;
  companies: AlertEventCompanyView[];
  companiesTotal: number;
  deliveryState: AlertDeliveryState | null;
  sentAt: string | null;
  createdAt: string | null;
}

/** TanStack Query keys shared by the builder (which invalidates) and the lists. */
export const ALERT_MONITORS_QUERY_KEY = ["alert-monitors"] as const;
export const ALERT_EVENTS_QUERY_KEY = ["alert-events"] as const;

export const conditionLabel: Record<AlertCondition, string> = {
  "short-interest-above": "Short interest above",
  "short-interest-rises": "Short interest rises by",
  "new-top-ten-entry": "New top-ten entry",
  "director-trade": "Director trade (Appendix 3Y)",
  "substantial-holder": "Substantial holder notice (603/604/605)",
  "capital-raising": "Capital raising announcement",
  "gross-short-spike": "T+1 gross short sales >=",
  "cash-runway-below": "Cash runway <=",
};

/**
 * The helper under the trigger. Industry scope evaluates every company in the
 * industry, so the copy says "any company"; the threshold is company-scale.
 */
export function conditionHelper(
  scope: AlertScope,
  condition: AlertCondition,
): string {
  switch (condition) {
    case "short-interest-above":
      return scope === "industry"
        ? "Notify when any company in this industry crosses the threshold."
        : "Notify when reported short interest crosses the threshold.";
    case "short-interest-rises":
      return scope === "industry"
        ? "Notify when any company in this industry's latest reported move is at least this many points."
        : "Notify when the latest reported move is at least this many points.";
    case "new-top-ten-entry":
      return "Notify when a company enters this industry's ten most-shorted companies.";
    case "director-trade":
      return scope === "industry"
        ? "Notify when any company in this industry lodges an ASX Appendix 3Y director trade."
        : "Notify when this company lodges an ASX Appendix 3Y director buy or sell.";
    case "substantial-holder":
      return scope === "industry"
        ? "Notify when any company in this industry lodges an ASX Form 603, 604 or 605 substantial holder notice."
        : "Notify when an institutional or major holder lodges Form 603, 604 or 605 on this stock.";
    case "capital-raising":
      return scope === "industry"
        ? "Notify when any company in this industry lodges a price-sensitive placement, SPP, entitlement offer or Appendix 3B."
        : "Notify when this company lodges a price-sensitive placement, SPP, entitlement offer or Appendix 3B.";
    case "gross-short-spike":
      return scope === "industry"
        ? "Notify when any company in this industry prints ASX T+1 daily gross short sales at or above this % of issued capital."
        : "Notify when ASX T+1 daily gross short sales hit or exceed this % of issued capital (3 days ahead of ASIC T+4).";
    case "cash-runway-below":
      return scope === "industry"
        ? "Notify when any cash-burning company in this industry reports Appendix 4C/5B funding runway at or below this many quarters."
        : "Notify when an Appendix 4C/5B filing reports estimated funding runway at or below this many quarters (cash-flow positive excluded).";
  }
}

/** The unit after the threshold box: points for rises, qtrs for cash runway, percent otherwise. */
export function thresholdUnit(condition: AlertCondition): "%" | "pts" | "qtrs" {
  if (condition === "short-interest-rises") return "pts";
  if (condition === "cash-runway-below") return "qtrs";
  return "%";
}

/** "5%" for above/gross short, "1 pts" for rises, "2 qtrs" for cash runway. */
export function formatThreshold(
  value: number | string,
  condition: AlertCondition,
): string {
  const unit = thresholdUnit(condition);
  if (unit === "pts") return `${value} pts`;
  if (unit === "qtrs") return `${value} qtrs`;
  return `${value}%`;
}

/**
 * The one-line description of a monitor, e.g. "BHP - short interest above 5% -
 * daily". An industry monitor says "any company", because every company in the
 * industry is checked and the email lists each one that triggered:
 * "Materials - any company's short interest above 5% - daily". A string threshold
 * is printed as typed, so a half-typed builder value still reads back.
 *
 * The evaluator's email subject and summary mirror this wording
 * (services/jobs/internal/jobs/alerts/email.go, summaryLine); change both together.
 */
export function buildMonitorSummary(spec: {
  target: string;
  scope?: AlertScope;
  condition: AlertCondition;
  threshold: number | string | null;
  cadence: AlertCadence;
}): string {
  const threshold =
    conditionUsesThreshold(spec.condition) && spec.threshold !== null
      ? ` ${formatThreshold(spec.threshold, spec.condition)}`
      : "";
  const cadence = spec.cadence.toLowerCase();
  const phraseFor = (cond: AlertCondition): string => {
    switch (cond) {
      case "short-interest-above":
        return "short interest above";
      case "short-interest-rises":
        return "short interest rises by";
      case "new-top-ten-entry":
        return "new top-ten entry";
      case "director-trade":
        return "director trade (Appendix 3Y)";
      case "substantial-holder":
        return "substantial holder notice (603/604/605)";
      case "capital-raising":
        return "capital raising announcement";
      case "gross-short-spike":
        return "T+1 gross short sales >=";
      case "cash-runway-below":
        return "cash runway <=";
    }
  };
  const phrase = phraseFor(spec.condition);
  if (spec.scope === "industry" && spec.condition !== "new-top-ten-entry") {
    return `${spec.target} - any company's ${phrase}${threshold} - ${cadence}`;
  }
  return `${spec.target} - ${phrase}${threshold} - ${cadence}`;
}

const reportDateFormat = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "2026-10-16" -> "16 Oct 2026". Dates are calendar dates, so no timezone shift. */
export function formatReportDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  return reportDateFormat.format(date);
}

/** Signed change to two places, e.g. "+0.40" or "-1.20". Never prints "-0.00". */
export function formatPoints(value: number): string {
  const rounded = Math.round(value * 100) / 100 + 0;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(2)}`;
}

export function deliveryCopy(state: AlertDeliveryState | null): string {
  switch (state) {
    case "sent":
      return "Emailed";
    case "pending":
      return "Queued";
    case "failed":
      return "Delivery failed";
    case "skipped-unentitled":
      return "Not sent: Premium required";
    case "skipped-no-email":
      return "Not sent: no email on your account";
    case "skipped-paused":
      return "Not sent: paused";
    case null:
      return "Status unknown";
  }
}

/** "Last triggered: 16 Oct 2026 report — Emailed", or "Last triggered: Never". */
export function lastTriggeredCopy(
  monitor: Pick<AlertMonitorView, "lastEventReportDate" | "lastDeliveryState">,
): string {
  if (!monitor.lastEventReportDate) return "Last triggered: Never";
  return `Last triggered: ${formatReportDate(monitor.lastEventReportDate)} report — ${deliveryCopy(monitor.lastDeliveryState)}`;
}

/** One company's movement in an event, e.g. "4.80% → 5.20% (+0.40 pts)". */
export function movementCopy(company: AlertEventCompanyView): string {
  const latest = `${company.latestPercent.toFixed(2)}%`;
  if (company.previousPercent === null)
    return `${latest} (no previous reading)`;
  const previous = `${company.previousPercent.toFixed(2)}%`;
  const change =
    company.changePoints === null
      ? ""
      : ` (${formatPoints(company.changePoints)} pts)`;
  return `${previous} → ${latest}${change}`;
}

/** Top-ten rank movement, e.g. "Ranked #3 (was not ranked)". Null when unranked. */
export function rankCopy(company: AlertEventCompanyView): string | null {
  if (company.rank <= 0) return null;
  const was =
    company.previousRank > 0 ? `#${company.previousRank}` : "not ranked";
  return `Ranked #${company.rank} (was ${was})`;
}

/**
 * Why an alert's last email was not sent, for the monitor row. null when the last
 * delivery was sent, failed or pending, since those are not about the account. A
 * no-email skip stops mattering once the address is verified: the next alert is
 * emailed, so the row says nothing then.
 */
export function skippedDeliveryNotice(
  state: AlertDeliveryState | null,
  { verified }: { verified: boolean },
): { label: string; detail: string; needsVerification: boolean } | null {
  switch (state) {
    case "skipped-no-email":
      if (verified) return null;
      return {
        label: "Not emailed: verify your email",
        detail:
          "Alerts are emailed only to a verified address. Verify yours to get them by email.",
        needsVerification: true,
      };
    case "skipped-unentitled":
      return {
        label: "Not emailed: no active Premium",
        detail:
          "Alerts are recorded, but Premium is not active, so no email was sent.",
        needsVerification: false,
      };
    case "skipped-paused":
      return {
        label: "Not emailed: paused",
        detail: "The monitor was paused before its email was sent.",
        needsVerification: false,
      };
    default:
      return null;
  }
}
