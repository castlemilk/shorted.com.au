/**
 * Sentences the uplift home builds from its model. Pure. Every figure is one
 * the model holds, rounded as it is displayed; a sentence whose figures are
 * missing is null, never a sentence with a gap or a 0 in it.
 */
import { formatCount, formatDay, formatPercent, roundTo } from "~/@/lib/format-figures";
import type { HomeReport, HomeReportLead } from "./model";

/** "In the report for 7 Dec, 289 stocks were more shorted and 72 less." Null without counts. */
export function reportCountsSentence(report: Pick<HomeReport, "date" | "counts">): string | null {
  if (!report.counts) return null;
  const { more, less } = report.counts;
  return `In the report for ${formatDay(report.date)}, ${formatCount(more)} ${more === 1 ? "stock was" : "stocks were"} more shorted and ${formatCount(less)} less.`;
}

/** "WiseTech Global rose from 10.93% to 16.38% short in a week, and entered the top 10." */
export function leadMoverSentence(lead: Pick<HomeReportLead, "name" | "mover">): string {
  const { kind, from, to, enteredTop10 } = lead.mover;
  const verb = kind === "riser" ? "rose" : "fell";
  const top10 = enteredTop10 ? ", and entered the top 10" : "";
  return `${lead.name} ${verb} from ${formatPercent(from)} to ${formatPercent(to)} short in a week${top10}.`;
}

/** "eased to", "rose to" or "held at", from the figures as displayed (two places). */
function movedTo(before: number, after: number): string {
  const a = roundTo(before, 2);
  const b = roundTo(after, 2);
  if (b > a) return "rose to";
  if (b < a) return "eased to";
  return "held at";
}

/**
 * "Since then, WiseTech Global eased to 15.63% on 8 Dec and 15.20% on 11 Dec."
 * Compared with the report's own figure for the stock. Null when no report has
 * come since.
 */
export function leadSinceSentence(lead: Pick<HomeReportLead, "name" | "mover" | "since">): string | null {
  const since = lead.since;
  if (!since) return null;
  const first = `${movedTo(lead.mover.to, since.first.si)} ${formatPercent(since.first.si)} on ${formatDay(since.first.date)}`;
  if (since.latest.date === since.first.date) return `Since then, ${lead.name} ${first}.`;
  return `Since then, ${lead.name} ${first} and ${formatPercent(since.latest.si)} on ${formatDay(since.latest.date)}.`;
}
