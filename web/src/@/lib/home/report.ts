/**
 * The weekly report block, the "Reports" rows, the report's lead stock and
 * its static price and short panel. Pure.
 */
import { formatCompanyName } from "~/@/lib/company-name";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import type { HomeReport, HomeReportLead, HomeReportRow } from "./model";
import { isIsoDay } from "./series";

/** The fields of a report mover the lead rule reads. */
export interface ReportMoverInput {
  code: string;
  name: string;
  currentPct: number;
  previousPct: number;
  change: number;
  significance: number;
}

/** A row of ListReports, as the home read keeps it. */
export interface ReportListInput {
  slug: string;
  headline: string;
  summary: string;
  reportDate: string;
}

export interface LeadCandidate {
  mover: ReportMoverInput;
  kind: "riser" | "faller";
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/** Citation markers ("[ref-1]", "[report-2]") out, whitespace collapsed. */
export function stripCitationMarkers(text: string): string {
  return text
    .replace(/\[(?:ref|report)-\d+\]/g, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The code as a whole word, in capitals ("WTC", "ASX:WTC"; not "wtc", not "WTCX"). */
function namesCode(text: string, code: string): boolean {
  return new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(code)}($|[^A-Za-z0-9])`).test(text);
}

/** The company's cleaned name as whole words, any case ("WiseTech Global"). */
function namesCompany(text: string, name: string): boolean {
  if (name.trim().length < 4) return false;
  return new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(name.trim())}($|[^A-Za-z0-9])`, "i").test(text);
}

/** The report's headline or summary names this mover, by code or by name. */
export function reportNames(
  report: { headline: string; summary: string },
  mover: { code: string; name: string },
): boolean {
  const code = mover.code.trim().toUpperCase();
  const name = formatCompanyName(mover.name, code);
  return [report.headline, report.summary].some(
    (text) => (code.length >= 3 && namesCode(text, code)) || (name !== code && namesCompany(text, name)),
  );
}

/**
 * The stock a weekly report leads with, or null. Candidates are the report's
 * own top riser and top faller (each list arrives sorted by significance);
 * the one with the greater significance is tried first. A candidate is
 * accepted only when the headline or the summary names it, by code or by
 * company name. Never guessed: no named candidate, no lead.
 */
export function identifyLead(
  report: { headline: string; summary: string },
  risers: readonly ReportMoverInput[],
  fallers: readonly ReportMoverInput[],
): LeadCandidate | null {
  const candidates: LeadCandidate[] = [];
  if (risers[0]?.code) candidates.push({ mover: risers[0], kind: "riser" });
  if (fallers[0]?.code) candidates.push({ mover: fallers[0], kind: "faller" });
  candidates.sort((a, b) => (b.mover.significance || 0) - (a.mover.significance || 0));
  return candidates.find((candidate) => reportNames(report, candidate.mover)) ?? null;
}

/** "Week 50, 2026" for "2026-W50"; the slug itself when it is not a week. */
export function weekTitle(slug: string): string {
  const match = /^(\d{4})-W(\d{2})$/.exec(slug);
  return match ? `Week ${Number(match[2])}, ${match[1]}` : slug;
}

/** "November 2026" for "2026-11"; the slug itself when it is not a month. */
export function monthTitle(slug: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(slug);
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  return match && month ? `${month} ${match[1]}` : slug;
}

/** The weekly report block without its lead (the lead is added once its panel loads). */
export function toHomeReport(
  weekly: ReportListInput,
  counts: { riserCount: number; fallerCount: number } | null | undefined,
): HomeReport | null {
  if (!weekly.slug || !weekly.headline.trim() || !isIsoDay(weekly.reportDate)) return null;
  const more = counts?.riserCount ?? 0;
  const less = counts?.fallerCount ?? 0;
  return {
    slug: weekly.slug,
    title: weekly.headline.trim(),
    href: weeklyReportPath(weekly.slug),
    label: `Weekly report, ${weekly.slug}`,
    date: weekly.reportDate,
    summary: stripCitationMarkers(weekly.summary ?? ""),
    // The report mapper writes 0 for a report that has no counts.
    counts: more > 0 || less > 0 ? { more, less } : null,
    lead: null,
  };
}

/** The "Reports" rows: the newest weekly, then the newest monthly, each when there is one. */
export function toReportRows(
  weekly: ReportListInput | null,
  monthly: ReportListInput | null,
): HomeReportRow[] {
  const rows: HomeReportRow[] = [];
  if (weekly?.slug && weekly.headline.trim()) {
    rows.push({
      id: `weekly-${weekly.slug}`,
      kind: "weekly",
      title: weekly.headline.trim(),
      href: weeklyReportPath(weekly.slug),
      meta: `Weekly · ${weekTitle(weekly.slug)}`,
      date: weekly.reportDate,
    });
  }
  if (monthly?.slug && monthly.headline.trim()) {
    rows.push({
      id: `monthly-${monthly.slug}`,
      kind: "monthly",
      title: monthly.headline.trim(),
      href: `/reports/monthly/${monthly.slug}`,
      meta: `Monthly · ${monthTitle(monthly.slug)}`,
      date: monthly.reportDate,
    });
  }
  return rows;
}

/** A dated value. */
export interface DayValue {
  date: string;
  value: number;
}

/** A dated price bar. */
export interface DayBar {
  date: string;
  close: number;
  volume: number | null;
}

/**
 * The lead's panel: price, short interest and volume on one date axis (the
 * union of the price and short dates, ascending). A session with no close (a
 * NULL stored as 0) has null price and volume; a date with no short report
 * has null short interest. Null when either series is empty.
 */
export function buildLeadPanel(
  lead: LeadCandidate,
  enteredTop10: boolean,
  reportDate: string,
  shorts: readonly DayValue[],
  bars: readonly DayBar[],
): HomeReportLead | null {
  const shortByDate = new Map<string, number>();
  for (const point of shorts) {
    if (isIsoDay(point.date) && Number.isFinite(point.value) && point.value >= 0) {
      shortByDate.set(point.date, point.value);
    }
  }
  const barByDate = new Map<string, DayBar>();
  for (const bar of bars) {
    if (isIsoDay(bar.date) && Number.isFinite(bar.close) && bar.close > 0) {
      barByDate.set(bar.date, bar);
    }
  }
  if (shortByDate.size === 0 || barByDate.size === 0) return null;
  const dates = [...new Set([...shortByDate.keys(), ...barByDate.keys()])].sort();
  const code = lead.mover.code.trim().toUpperCase();

  const after = [...shortByDate.entries()]
    .filter(([date]) => date > reportDate)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const firstAfter = after[0];
  const latestAfter = after.at(-1);

  return {
    code,
    name: formatCompanyName(lead.mover.name, code),
    dates,
    price: dates.map((date) => barByDate.get(date)?.close ?? null),
    short: dates.map((date) => shortByDate.get(date) ?? null),
    volume: dates.map((date) => {
      const volume = barByDate.get(date)?.volume;
      return typeof volume === "number" && Number.isFinite(volume) && volume >= 0 ? volume : null;
    }),
    mover: {
      kind: lead.kind,
      from: lead.mover.previousPct,
      to: lead.mover.currentPct,
      change: lead.mover.change,
      enteredTop10,
    },
    since:
      firstAfter && latestAfter
        ? {
            first: { date: firstAfter[0], si: firstAfter[1] },
            latest: { date: latestAfter[0], si: latestAfter[1] },
          }
        : null,
  };
}
