import { timestampToMs } from "~/@/lib/cache-freshness";

export type CorporateActionKind =
  | "consolidation"
  | "split"
  | "ticker-change"
  | "deferred-settlement";

export interface CorporateActionEvent {
  id: string;
  kind: Exclude<CorporateActionKind, "deferred-settlement">;
  issuerName: string;
  /** All ASX codes reported by ASIC across the transition (normal + deferred settlement). */
  codes: readonly string[];
  /** Inclusive ISO trading date (Australia/Sydney) when deferred/transition trading began. */
  effectiveStart: string;
  /** Exclusive ISO trading date (Australia/Sydney) when normal single-code trading resumed. */
  normalTradingResumed: string;
  ratioLabel?: string;
  sourceLabel: string;
  sourceUrl: string;
  summary: string;
}

export type ComparisonExclusionReason =
  | CorporateActionKind
  | "missing-dates";

export interface ShortComparisonVerdict {
  comparable: boolean;
  reason?: ComparisonExclusionReason;
  event?: CorporateActionEvent;
  note?: string;
}

/**
 * Authoritative registry of dated ASX corporate actions and code transitions
 * that affect ASIC daily short-position continuity across instrument codes.
 *
 * Raw ASIC counts and percentages are preserved as reported; this registry
 * prevents synthetic cross-transition deltas from being presented as organic
 * weekly shorting or covering.
 */
export const CORPORATE_ACTIONS: readonly CorporateActionEvent[] = [
  {
    id: "asx-1334-26-11-zip-consolidation",
    kind: "consolidation",
    issuerName: "Zip Co Limited",
    codes: ["ZIP", "ZIPDC"],
    effectiveStart: "2026-11-23",
    normalTradingResumed: "2026-12-02",
    ratioLabel: "1-for-5 consolidation",
    sourceLabel: "ASX Notice 1334.26.11",
    sourceUrl:
      "https://asxonline.com/content/asxonline/public/notices/2026/november/1334.26.11.html",
    summary:
      "Consolidated shares traded on a deferred-settlement basis under ZIPDC from 23 November 2026 before normal ZIP trading resumed on 2 December 2026.",
  },
];

// Standard ASX 5-character deferred-settlement / reorganisation temporary suffixes.
const DEFERRED_SETTLEMENT_RE = /^[A-Z0-9]{3}(?:DA|DB|DC|DD|DE|DN)$/;

const dateInSydney = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Australia/Sydney",
});

export function normalizeAsxCode(code: string): string {
  return code.trim().toUpperCase();
}

export function isDeferredSettlementCode(code: string): boolean {
  return DEFERRED_SETTLEMENT_RE.test(normalizeAsxCode(code));
}

export function toSydneyTradingDate(timestamp: unknown): string | null {
  const ms = timestampToMs(timestamp);
  if (ms === null || !Number.isFinite(new Date(ms).getTime())) return null;
  const pieces = dateInSydney.formatToParts(new Date(ms));
  const part = (type: string) =>
    pieces.find((piece) => piece.type === type)?.value;
  const y = part("year");
  const m = part("month");
  const d = part("day");
  if (!y || !m || !d) return null;
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Returns the registered corporate action for a ticker, optionally filtered to
 * whether `asOfIso` falls within the transition window (or within `bufferDays`
 * after normal trading resumed, so post-event snapshots still carry context).
 */
export function findCorporateActionForCode(
  code: string,
  asOfIso?: string | null,
  bufferDays = 14,
): CorporateActionEvent | null {
  const upper = normalizeAsxCode(code);
  const cleanDate =
    typeof asOfIso === "string" && /^\d{4}-\d{2}-\d{2}/.test(asOfIso)
      ? asOfIso.slice(0, 10)
      : null;

  for (const event of CORPORATE_ACTIONS) {
    if (!event.codes.includes(upper)) continue;
    if (!cleanDate) return event;
    const windowEnd = addDaysIso(event.normalTradingResumed, bufferDays);
    if (cleanDate >= event.effectiveStart && cleanDate <= windowEnd) {
      return event;
    }
  }
  return null;
}

export function corporateActionComparisonNote(
  reason: ComparisonExclusionReason,
  event?: CorporateActionEvent,
): string {
  switch (reason) {
    case "consolidation":
      return event?.ratioLabel
        ? `Weekly comparison unavailable across the ${event.ratioLabel} (${event.sourceLabel}).`
        : "Weekly comparison unavailable across the share consolidation.";
    case "split":
      return event?.ratioLabel
        ? `Weekly comparison unavailable across the ${event.ratioLabel} (${event.sourceLabel}).`
        : "Weekly comparison unavailable across the share split.";
    case "ticker-change":
      return event
        ? `Weekly comparison unavailable across the ticker transition (${event.sourceLabel}).`
        : "Weekly comparison unavailable across the ticker transition.";
    case "deferred-settlement":
      return "Weekly comparison unavailable for deferred-settlement temporary ASX codes.";
    case "missing-dates":
      return "Weekly comparison unavailable for these report dates.";
  }
}

/**
 * Evaluates whether a start..end short-interest window can be compared as a
 * continuous weekly delta for a given ASX code.
 */
export function evaluateShortComparisonWindow(params: {
  code: string;
  firstTimestamp: unknown;
  lastTimestamp: unknown;
}): ShortComparisonVerdict {
  const upper = normalizeAsxCode(params.code);
  const matchingEvents = CORPORATE_ACTIONS.filter((ev) =>
    ev.codes.includes(upper),
  );

  if (matchingEvents.length > 0) {
    const first = toSydneyTradingDate(params.firstTimestamp);
    const last = toSydneyTradingDate(params.lastTimestamp);
    if (!first || !last || first >= last) {
      return {
        comparable: false,
        reason: "missing-dates",
        event: matchingEvents[0],
        note: corporateActionComparisonNote("missing-dates", matchingEvents[0]),
      };
    }
    for (const event of matchingEvents) {
      if (first < event.normalTradingResumed && last >= event.effectiveStart) {
        return {
          comparable: false,
          reason: event.kind,
          event,
          note: corporateActionComparisonNote(event.kind, event),
        };
      }
    }
  }

  if (isDeferredSettlementCode(upper)) {
    return {
      comparable: false,
      reason: "deferred-settlement",
      note: corporateActionComparisonNote("deferred-settlement"),
    };
  }

  return { comparable: true };
}

export interface PairComparisonCaveat {
  kind: "date-mismatch" | "corporate-action";
  message: string;
  sourceLabel?: string;
  sourceUrl?: string;
}

/**
 * Produces provenance caveats for side-by-side stock comparisons when report
 * dates diverge between the two securities or when either ticker is in/near a
 * registered corporate-action transition.
 */
export function evaluatePairComparisonCaveats(params: {
  codeA: string;
  dateA?: string | null;
  codeB: string;
  dateB?: string | null;
}): PairComparisonCaveat[] {
  const caveats: PairComparisonCaveat[] = [];
  const isoA =
    typeof params.dateA === "string" && /^\d{4}-\d{2}-\d{2}/.test(params.dateA)
      ? params.dateA.slice(0, 10)
      : null;
  const isoB =
    typeof params.dateB === "string" && /^\d{4}-\d{2}-\d{2}/.test(params.dateB)
      ? params.dateB.slice(0, 10)
      : null;

  if (isoA && isoB && isoA !== isoB) {
    caveats.push({
      kind: "date-mismatch",
      message: `Report dates differ: ${normalizeAsxCode(params.codeA)} reflects ASIC data from ${isoA}, while ${normalizeAsxCode(params.codeB)} reflects ${isoB}.`,
    });
  }

  for (const [code, iso] of [
    [params.codeA, isoA],
    [params.codeB, isoB],
  ] as const) {
    const upper = normalizeAsxCode(code);
    const event = findCorporateActionForCode(upper, iso);
    if (event) {
      caveats.push({
        kind: "corporate-action",
        message: `${upper}: ${event.summary}`,
        sourceLabel: event.sourceLabel,
        sourceUrl: event.sourceUrl,
      });
    } else if (isDeferredSettlementCode(upper)) {
      caveats.push({
        kind: "corporate-action",
        message: `${upper} is an ASX deferred-settlement temporary code; short-interest readings may not be directly comparable with normal trading codes.`,
      });
    }
  }

  return caveats;
}
