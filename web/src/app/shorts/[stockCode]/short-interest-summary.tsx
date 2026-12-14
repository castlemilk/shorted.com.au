import { comparisonNote, describeShortMove, trailingComparison, type ComparisonReason } from "~/@/lib/stocks/short-comparison";
import { shortPercentFigure } from "~/@/lib/stocks/short-percent";
import {
  getDailyShortSeries,
  reportDate,
  type DailyShortPoint,
} from "~/app/actions/getDailyShortSeries";

/**
 * Templated short-interest summary — the prose paragraph that competitors beat
 * our data-only stock pages with on "[ticker] short interest" queries.
 *
 * Deliberately factual template prose, not synthesized editorial: every clause
 * is a formatted number from data this page ALREADY fetched. The daily series
 * is React-cached per render and is the same one `getLatestShortDate` reads,
 * so this adds zero backend calls.
 *
 * Every clause degrades independently. A missing delta drops its sentence; a
 * missing report date falls back to "in the latest ASIC report". Nothing here
 * may ever render "undefined%" or "as of null".
 */

export interface ShortInterestDeltas {
  change7d: number | null;
  change30d: number | null;
  change90d: number | null;
  peakPct: number | null;
  peakDate: Date | null;
  latestPoint?: DailyShortPoint;
  withheld30d?: ComparisonReason;
}

/**
 * Percentage-point changes over trailing windows, measured from the LATEST
 * report in the series (never from `new Date()` — ASIC publishes T+4, so
 * "30 days ago" anchored on today would silently shorten every window).
 *
 * Computed from every ASIC report, not the weekly means the chart's MAX series
 * holds: those moved each change by the difference between two weeks' means
 * and flattened the peak into its week. Returns all-nulls rather than throwing
 * when the series is unavailable.
 */
export async function getShortInterestDeltas(
  stockCode: string,
): Promise<ShortInterestDeltas> {
  const empty: ShortInterestDeltas = {
    change7d: null,
    change30d: null,
    change90d: null,
    peakPct: null,
    peakDate: null,
  };
  let series: DailyShortPoint[];
  try {
    series = await getDailyShortSeries(stockCode);
  } catch {
    return empty;
  }

  const latestPoint = series.at(-1);
  if (!latestPoint) return empty;
  const thirty = trailingComparison(stockCode, series, 30);
  let peak = latestPoint;
  for (const p of series) if (p.pct > peak.pct) peak = p;

  return {
    change7d: trailingComparison(stockCode, series, 7).change,
    change30d: thirty.change,
    change90d: trailingComparison(stockCode, series, 90).change,
    ...(thirty.reason ? { withheld30d: thirty.reason } : {}),
    peakPct: peak.pct,
    peakDate: reportDate(peak),
    latestPoint,
  };
}

function fmtMonthYear(date: Date): string {
  return date.toLocaleDateString("en-AU", {
    month: "long",
    year: "numeric",
    timeZone: "Australia/Sydney",
  });
}

interface ShortInterestSummaryProps {
  stockCode: string;
  companyName: string;
  industry: string;
  shortPct: number | undefined;
  shortPositions: number | undefined;
  /** "as of 12 Aug 2026" or "in the latest ASIC report" — never a raw date. */
  asOfClause: string;
  deltas: ShortInterestDeltas;
  /**
   * `"card"` (the default) is the bordered card with its own bottom margin.
   * `"bare"` is the same text with no border, background, padding or margin,
   * for a parent that already is the card (the Overview's About card) and
   * spaces its own children.
   */
  variant?: "card" | "bare";
}

export function ShortInterestSummary({
  stockCode,
  companyName,
  industry,
  shortPct,
  shortPositions,
  asOfClause,
  deltas,
  variant = "card",
}: ShortInterestSummaryProps) {
  const { change7d, change30d, change90d, peakPct, peakDate } = deltas;

  // Sentence 1 — the headline fact.
  const positions =
    shortPositions !== undefined
      ? new Intl.NumberFormat("en-AU").format(shortPositions)
      : null;

  // "<0.01%" for a position too small to state, never "0.00%" (the page's
  // one rule, ~/@/lib/stocks/short-percent).
  const figure = shortPercentFigure(shortPct);
  const lead = figure
    ? `${companyName} (ASX:${stockCode}) has ${figure} of its shares on issue reported as short positions ${asOfClause}${
        positions ? `, or ${positions} shares` : ""
      }.`
    : shortPct === 0
      ? `${companyName} (ASX:${stockCode}) had no reportable short positions ${asOfClause}.`
      : `Reported short interest is unavailable for ${companyName} (ASX:${stockCode}).`;

  // Sentence 2 — recent direction. Prefer the 30-day window (the one the
  // query cluster asks about); fall back to 7-day, then 90-day.
  const primary =
    change30d !== null
      ? { days: 30, value: change30d }
      : change7d !== null
        ? { days: 7, value: change7d }
        : change90d !== null
          ? { days: 90, value: change90d }
          : null;

  const secondary =
    primary?.days === 30 && change90d !== null
      ? { days: 90, value: change90d }
      : primary?.days === 30 && change7d !== null
        ? { days: 7, value: change7d }
        : null;

  const trendSentence = primary
    ? `Over the past ${primary.days} days that figure has ${describeShortMove(primary.value)}${
        secondary ? `, and over ${secondary.days} days it has ${describeShortMove(secondary.value)}` : ""
      }.`
    : null;

  // Sentence 3 — historical context, only when the peak is meaningfully
  // above the current level (otherwise it restates sentence 1).
  const peakSentence =
    peakPct !== null && peakDate && shortPct !== undefined && shortPct > 0 && peakPct > shortPct + 0.05
      ? `Its highest recorded short interest was ${peakPct.toFixed(2)}% in ${fmtMonthYear(peakDate)}.`
      : null;

  // Sentence 4 — provenance + sector, the E-E-A-T close.
  const closing = `${
    industry ? `${stockCode} is classified in the ${industry} industry. ` : ""
  }All figures come from official ASIC short position reports, published with a four trading-day (T+4) delay.`;

  return (
    <section
      aria-label={`${stockCode} short interest summary`}
      className={
        variant === "bare" ? undefined : "mb-6 rounded-lg border bg-card px-4 py-3"
      }
    >
      <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
        <span className="text-foreground">{lead}</span>
        {trendSentence ? ` ${trendSentence}` : ""}
        {deltas.withheld30d ? ` ${comparisonNote(deltas.withheld30d, "30-day")}` : ""}
        {peakSentence ? ` ${peakSentence}` : ""}
        {` ${closing}`}
      </p>
    </section>
  );
}
