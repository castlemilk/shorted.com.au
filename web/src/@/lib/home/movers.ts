/**
 * The one-month movers among the ranking, and the largest rise. Pure.
 */
import { roundTo } from "~/@/lib/format-figures";
import type { ShortRow } from "~/@/lib/shorts/rows";
import {
  HOME_MOVERS_SIZE,
  HOME_PERIOD_1M,
  HOME_SERIES_MAX_POINTS,
  type HomeMovers,
  type HomeRiseFigure,
} from "./model";
import type { IndustryLookup, LogoLookup } from "./ranking";
import { readSeries, toShortRow } from "./ranking";
import {
  alignSeries,
  firstSession,
  newestDate,
  periodChange,
  type LooseTopShortsRow,
} from "./series";

/** How a note names the period ("Fewer than two reports in the month"). */
const MONTH_LABEL = "the month";

function byCode(a: ShortRow, b: ShortRow): number {
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}

/** Largest rise first; equal changes (as displayed) in code order. */
function byRise(a: ShortRow, b: ShortRow): number {
  return roundTo(b.change!, 2) - roundTo(a.change!, 2) || byCode(a, b);
}

/** Largest fall first; equal changes (as displayed) in code order. */
function byFall(a: ShortRow, b: ShortRow): number {
  return roundTo(a.change!, 2) - roundTo(b.change!, 2) || byCode(a, b);
}

/**
 * The movers block. `ranking` is the 3M ranking (its order and membership);
 * `monthRows` is the 1M read. Null when the 1M read holds nothing or its newest
 * report is not `asAt` (one block, one date: a month read from another report
 * would compare a different span).
 *
 * A ranking row absent from the 1M read had fewer than two reports in the
 * month and gets no change. Rises and falls are judged on the change as
 * displayed (two places): +0.00 is neither. Fewer than five qualify: fewer.
 */
export function buildMovers1m(
  ranking: readonly ShortRow[],
  monthRows: readonly LooseTopShortsRow[] | null | undefined,
  asAt: string,
  options: { industries?: IndustryLookup | null; logos?: LogoLookup | null; size?: number } = {},
): HomeMovers | null {
  const { series } = readSeries(monthRows);
  const to = newestDate(series);
  const from = firstSession(series);
  if (!to || !from || to !== asAt) return null;

  const byCode = new Map(series.map((item) => [item.code, item]));
  const aligned = alignSeries(series, HOME_SERIES_MAX_POINTS);
  const indexOf = new Map(series.map((item, index) => [item.code, index]));

  const rows: ShortRow[] = [];
  const charted = new Map<string, ShortRow>();
  for (const rankRow of ranking) {
    const item = byCode.get(rankRow.code);
    if (!item) {
      rows.push({
        ...rankRow,
        change: null,
        changeNote: "Fewer than two reports in the month",
        series: null,
      });
      continue;
    }
    const change = periodChange(item, from, to, MONTH_LABEL);
    const base = toShortRow(item, {
      industries: options.industries,
      logos: options.logos,
      change: change.change,
      changeNote: change.note,
      series: null,
    });
    // The ranking row's name, industry and logo are the ones the page shows.
    const row: ShortRow = {
      ...base,
      name: rankRow.name,
      industry: rankRow.industry,
      logoSrc: rankRow.logoSrc,
    };
    rows.push(row);
    charted.set(row.code, {
      ...row,
      series: aligned.values[indexOf.get(item.code)!] ?? null,
    });
  }

  const size = options.size ?? HOME_MOVERS_SIZE;
  const comparable = rows.filter((row) => row.change !== null);
  const rises = comparable
    .filter((row) => roundTo(row.change!, 2) > 0)
    .sort(byRise)
    .slice(0, size)
    .map((row) => charted.get(row.code)!);
  const falls = comparable
    .filter((row) => roundTo(row.change!, 2) < 0)
    .sort(byFall)
    .slice(0, size)
    .map((row) => charted.get(row.code)!);

  return { period: HOME_PERIOD_1M, from, to, dates: aligned.dates, rises, falls, rows };
}

/** The largest one-month rise, or null when nothing rose. */
export function largestRise(movers: HomeMovers | null): HomeRiseFigure | null {
  const row = movers?.rises[0];
  if (!movers || !row) return null;
  return { row, from: movers.from, to: movers.to };
}
