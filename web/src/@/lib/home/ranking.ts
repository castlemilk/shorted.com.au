/**
 * The ranking, its rows and the key figures drawn from it. Pure.
 */
import { formatCompanyName } from "~/@/lib/company-name";
import { roundTo } from "~/@/lib/format-figures";
import { industryLabel } from "~/@/lib/industry-placeholder";
import type { ShortPeriod, ShortRow } from "~/@/lib/shorts/rows";
import {
  HOME_SERIES_MAX_POINTS,
  HOME_TEN_PLUS_THRESHOLD,
  type HomeRanking,
  type HomeTenPlusFigure,
} from "./model";
import {
  alignSeries,
  firstSession,
  newestDate,
  periodChange,
  tidy,
  toHomeSeries,
  type HomeSeries,
  type LooseTopShortsRow,
} from "./series";

/** Industry per code from the summary read; a code absent or blank has none. */
export type IndustryLookup = ReadonlyMap<string, string>;
/** Verified logo URL per code. */
export type LogoLookup = ReadonlyMap<string, string>;

/** Industry from a summary answer, keyed by upper-case code, placeholders dropped. */
export function industryLookupFrom(
  rows: readonly LooseTopShortsRow[] | null | undefined,
): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const row of rows ?? []) {
    const code = row?.productCode?.trim().toUpperCase();
    const industry = industryLabel(row?.industry);
    if (code && industry) lookup.set(code, industry);
  }
  return lookup;
}

/** The series of a read, in its order, with rows that carry no dated point left out. */
export function readSeries(rows: readonly LooseTopShortsRow[] | null | undefined): {
  series: HomeSeries[];
  dropped: number;
} {
  const series: HomeSeries[] = [];
  let dropped = 0;
  const seen = new Set<string>();
  for (const row of rows ?? []) {
    const item = toHomeSeries(row);
    if (!item || seen.has(item.code)) {
      dropped += 1;
      continue;
    }
    seen.add(item.code);
    series.push(item);
  }
  return { series, dropped };
}

/** A ShortRow from a series: its newest point is its figure and its date. */
export function toShortRow(
  item: HomeSeries,
  options: {
    industries?: IndustryLookup | null;
    logos?: LogoLookup | null;
    change: number | null;
    changeNote?: string;
    series: (number | null)[] | null;
  },
): ShortRow {
  const last = item.points.at(-1)!;
  const row: ShortRow = {
    code: item.code,
    name: formatCompanyName(item.name, item.code),
    logoSrc: options.logos?.get(item.code) ?? null,
    industry: options.industries?.get(item.code) ?? null,
    si: tidy(last.pct),
    date: last.date,
    change: options.change,
    series: options.series,
  };
  if (options.change === null && options.changeNote) row.changeNote = options.changeNote;
  return row;
}

/**
 * The ranking of a period's read: every row with its change over the period
 * (from the read's first session to its newest report date) and its series on
 * one shared axis. Null when the read holds no dated row.
 */
export function buildRanking(
  rows: readonly LooseTopShortsRow[] | null | undefined,
  options: {
    period: ShortPeriod;
    /** How a note names the period, e.g. "the 3 months". */
    periodLabel: string;
    limit: number;
    industries?: IndustryLookup | null;
    logos?: LogoLookup | null;
    maxPoints?: number;
  },
): { ranking: HomeRanking; series: HomeSeries[] } | null {
  const read = readSeries(rows);
  const series = read.series.slice(0, options.limit);
  const to = newestDate(series);
  const from = firstSession(series);
  if (!to || !from || series.length === 0) return null;
  const aligned = alignSeries(series, options.maxPoints ?? HOME_SERIES_MAX_POINTS);
  const shortRows = series.map((item, index) => {
    const change = periodChange(item, from, to, options.periodLabel);
    return toShortRow(item, {
      industries: options.industries,
      logos: options.logos,
      change: change.change,
      changeNote: change.note,
      series: aligned.values[index] ?? null,
    });
  });
  return {
    ranking: {
      period: options.period,
      rows: shortRows,
      dates: aligned.dates,
      from,
      to,
      total: shortRows.length,
      dropped: read.dropped,
    },
    series,
  };
}

/** The most shorted stock in the report: the first ranking row dated `asAt`. */
export function mostShorted(rows: readonly ShortRow[], asAt: string): ShortRow | null {
  return rows.find((row) => row.date === asAt) ?? null;
}

/**
 * Stocks at 10% or more short among the ranking's rows dated `asAt`, judged on
 * the figure as displayed (two places), so 9.996 counts as the 10.00% it reads.
 */
export function tenPlusCount(
  rows: readonly ShortRow[],
  asAt: string,
  threshold = HOME_TEN_PLUS_THRESHOLD,
): HomeTenPlusFigure | null {
  const current = rows.filter((row) => row.date === asAt);
  if (current.length === 0) return null;
  return {
    count: current.filter((row) => roundTo(row.si, 2) >= threshold).length,
    of: current.length,
    excluded: rows.length - current.length,
    threshold,
    label: `${threshold}% or more short`,
  };
}
