import { THEMES, type ThemeDefinition } from "~/@/lib/themes/registry";
import { themePicture, type HomePicture } from "./home-pictures";
import type { HomeRow } from "./home-shorts";

/**
 * What the top of the home page says, worked out from the newest full ASIC report. Nothing here
 * depends on an article, or on which industries happen to be crowded today.
 */
export type DayRow = Pick<HomeRow, "code" | "name" | "pct" | "series">;
export interface NamedIndustry {
  /** Of /themes. */
  slug: string;
  word: string;
  picture: HomePicture | null;
  /** Its companies among the most shorted, most shorted first. */
  codes: string[];
}
export interface WeekMove {
  row: DayRow;
  /** Percentage points since the report of a week before. */
  points: number;
  /** Where that report stands in the row's history. */
  since: number;
}
/** What a tile beside the headline shows. */
export type DaySlot = { kind: "industry"; industry: NamedIndustry } | { kind: "move"; move: WeekMove };
export interface Day {
  headline: string;
  /** Two at most. */
  slots: DaySlot[];
}

export const DAY_TOP = 20;
/** Companies of the top 20 that make an industry crowded. */
const ENTER = 4;
/** And that keep it so, once it was: a headline must not flicker from day to day. */
const STAY = 3;
const WEEK_DAYS = 7;
/** A history has gaps: days that were not reported, and some left out to keep it short. */
const LONGEST_WEEK = 12;
const TILES = 2;

const round = (value: number) => Math.round(value * 100) / 100;

type Theme = Pick<ThemeDefinition, "slug" | "word" | "tickers">;

function crowded(
  top: readonly DayRow[],
  earlier: readonly (readonly string[])[],
  themes: readonly Theme[],
): NamedIndustry[] {
  const hits = themes
    .map((theme, order) => {
      const members = (codes: readonly string[]) => codes.filter((code) => theme.tickers.includes(code));
      const was = Math.max(0, ...earlier.map((codes) => members(codes).length));
      return { theme, order, codes: members(top.map(({ code }) => code)), need: was >= ENTER ? STAY : ENTER };
    })
    .sort((a, b) => b.codes.length - a.codes.length || a.order - b.order);
  const taken = new Set<string>();
  const named: NamedIndustry[] = [];
  for (const { theme, codes: all, need } of hits) {
    // A company counts once, so that battery metals never repeats lithium.
    const codes = all.filter((code) => !taken.has(code));
    if (named.length === TILES || codes.length < need) continue;
    codes.forEach((code) => taken.add(code));
    named.push({ slug: theme.slug, word: theme.word, picture: themePicture(theme.slug), codes });
  }
  return named;
}

/** A row's change over the week to its newest report, or null when no report stands near that day. */
function weekOf(row: DayRow): WeekMove | null {
  const { days, values } = row.series;
  const last = days.at(-1) ?? 0;
  const since = days.findLastIndex((day) => day <= last - WEEK_DAYS);
  if (since < 0 || last - days[since]! > LONGEST_WEEK) return null;
  return { row, since, points: round(values.at(-1)! - values[since]!) };
}

/**
 * `rows` is the ranking, most shorted first. `earlier` is the top 20 codes of up to four reports
 * before it. Null without a ranking.
 */
export function readTheDay(
  rows: readonly DayRow[],
  earlier: readonly (readonly string[])[] = [],
  themes: readonly Theme[] = Object.values(THEMES),
): Day | null {
  const top = rows.slice(0, DAY_TOP);
  if (top.length === 0) return null;
  const named = crowded(top, earlier, themes);
  const moves = top.flatMap((row) => weekOf(row) ?? []).sort((a, b) => b.points - a.points);
  const [first, last] = [moves[0], moves.at(-1)];
  const spare = [
    ...(first && first.points > 0 ? [first] : []),
    ...(last && last.points < 0 ? [last] : []),
  ];
  const words = named.map(({ word }) => word).join(" and ");
  return {
    headline: words
      ? `Short sellers are crowded into ${words}.`
      : "Short sellers are spread across the market.",
    slots: [
      ...named.map((industry): DaySlot => ({ kind: "industry", industry })),
      ...spare.map((move): DaySlot => ({ kind: "move", move })),
    ].slice(0, TILES),
  };
}
