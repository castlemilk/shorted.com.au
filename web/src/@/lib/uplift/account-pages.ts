import { shortDate } from "~/@/components/uplift/format";
import { seriesDates, toHomeRow, type RawSeries } from "./home-shorts";

/** What the picture beside the sign-in form says of the newest ASIC report. */
export interface ReportLine {
  kicker: string;
  title: string;
  /** Where the position stood at the start of the period, when the two can be compared. */
  sub?: string;
}

/**
 * The most shorted stock of the newest report among `ranked`, most shorted first. A stock whose
 * last report is older (it no longer trades, or left the reports) is passed over. Null when
 * nothing is dated.
 */
export function reportLine(ranked: readonly RawSeries[]): ReportLine | null {
  const rows = ranked.map((raw, index) => {
    const row = toHomeRow(raw, index + 1);
    return { row, date: row.series.start ? seriesDates(row.series).at(-1) : undefined };
  });
  const newest = rows.reduce((latest, { date }) => (date && date > latest ? date : latest), "");
  const top = rows.find(({ date }) => newest !== "" && date === newest)?.row;
  if (!top) return null;
  const then = top.series.values[0];
  return {
    kicker: `ASIC report, ${shortDate(newest, true)}`,
    title: `${top.name} is the most shorted stock on the ASX, at ${top.pct.toFixed(2)}%.`,
    ...(top.change !== null && then !== undefined && top.series.start !== newest
      ? { sub: `It was ${then.toFixed(2)}% on ${shortDate(top.series.start)}.` }
      : {}),
  };
}
