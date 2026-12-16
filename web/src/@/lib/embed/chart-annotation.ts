import { isIsoDay } from "~/@/components/charts/chart-anchor";
import type { ChartIndicatorId } from "~/@/components/charts/chart-indicators";

/** Maximum length for a public chart annotation carried in a share URL. */
export const MAX_CHART_NOTE_LENGTH = 160;
/** Maximum number of indicators preserved in a shared chart URL. */
export const MAX_SHARED_INDICATORS = 5;

export const NOTE_PARAM = "note";
export const MARK_PARAM = "mark";
export const INDICATORS_PARAM = "ind";

/**
 * Exhaustive allowlist of ChartIndicatorId values kept decoupled from
 * chart-indicators.ts so URL/share helpers never pull chart math into client
 * first-load chunks.
 */
const INDICATOR_ALLOWLIST: Record<ChartIndicatorId, true> = {
  sma20: true,
  sma50: true,
  ema20: true,
  wma20: true,
  "short-avg-30d": true,
  sma200: true,
  bb20: true,
  rsi14: true,
  macd: true,
  "price-drawdown": true,
  "short-avg-90d": true,
  "short-bb20": true,
  "short-zscore": true,
  "short-velocity": true,
};

const INDICATOR_SET = new Set<string>(Object.keys(INDICATOR_ALLOWLIST));

/**
 * Public annotation state attached to a shared chart link.
 * Only explicitly public fields are permitted here (no user IDs, emails, or
 * private workspace state).
 */
export interface ChartShareAnnotation {
  /** Short public thesis note or question shown above the shared chart. */
  note?: string;
  /** Highlighted trading/report date (YYYY-MM-DD) referenced by the note. */
  mark?: string;
  /** Allowlisted indicators active when the chart was shared. */
  indicators?: readonly ChartIndicatorId[];
}

/**
 * Clean a user-supplied public note for safe inclusion in URLs, HTML text,
 * Markdown, and CSV metadata:
 * - strips ASCII control characters and newlines
 * - removes angle brackets so raw HTML tags cannot be smuggled into share text
 * - collapses repeated whitespace and enforces MAX_CHART_NOTE_LENGTH
 */
export function sanitizeChartNote(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_CHART_NOTE_LENGTH).trim() || null;
}

/**
 * Parse a highlighted date (`?mark=YYYY-MM-DD`). Rejects invalid calendar days,
 * dates before 2010-01-01, and dates after the upper bound (`maxDay`, either
 * the pinned anchor day or today in Sydney).
 */
export function parseAnnotationMark(
  raw: string | null | undefined,
  maxDay?: string,
): string | null {
  const value = raw?.trim();
  if (!isIsoDay(value) || value < "2010-01-01") return null;
  if (maxDay !== undefined && value > maxDay) return null;
  return value;
}

/**
 * Parse a comma-separated indicator list (`?ind=sma20,bb20`), keeping only
 * known ChartIndicatorId values in stable deduplicated order.
 */
export function parseSharedIndicators(
  raw: string | null | undefined,
): ChartIndicatorId[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const seen = new Set<ChartIndicatorId>();
  const result: ChartIndicatorId[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim().toLowerCase();
    if (!INDICATOR_SET.has(id)) continue;
    const typed = id as ChartIndicatorId;
    if (seen.has(typed)) continue;
    seen.add(typed);
    result.push(typed);
    if (result.length >= MAX_SHARED_INDICATORS) break;
  }
  return result;
}

/** Parse annotation fields from URLSearchParams-like input. */
export function readChartAnnotation(
  params: { get(name: string): string | null },
  maxDay?: string,
): ChartShareAnnotation {
  const note = sanitizeChartNote(params.get(NOTE_PARAM));
  const mark = parseAnnotationMark(params.get(MARK_PARAM), maxDay);
  const indicators = parseSharedIndicators(params.get(INDICATORS_PARAM));
  return {
    ...(note ? { note } : {}),
    ...(mark ? { mark } : {}),
    ...(indicators.length > 0 ? { indicators } : {}),
  };
}

/**
 * Serialize annotation fields into query params, omitting absent values so
 * links without annotations stay byte-for-byte identical to existing URLs.
 */
export function annotationQuery(
  annotation: ChartShareAnnotation | null | undefined,
): Record<string, string | undefined> {
  if (!annotation) return {};
  const note = sanitizeChartNote(annotation.note);
  const mark = parseAnnotationMark(annotation.mark);
  const indicators = annotation.indicators
    ? parseSharedIndicators(annotation.indicators.join(","))
    : [];
  return {
    [NOTE_PARAM]: note ?? undefined,
    [MARK_PARAM]: mark ?? undefined,
    [INDICATORS_PARAM]:
      indicators.length > 0 ? indicators.join(",") : undefined,
  };
}
