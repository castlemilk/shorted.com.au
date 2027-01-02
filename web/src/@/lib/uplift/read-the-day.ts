import { THEMES, type ThemeDefinition } from "~/@/lib/themes/registry";
import type { HomeRow } from "./home-shorts";

/**
 * What the top of the home page says, worked out from the newest full ASIC report. Nothing here
 * depends on an article, or on which industries happen to be crowded today.
 */
export type DayRow = Pick<HomeRow, "code">;
export interface Day {
  headline: string;
  /** The companies of the industries it names. */
  named: string[];
}

export const DAY_TOP = 20;
/** Companies of the top 20 that make an industry crowded. */
const ENTER = 4;
/** And that keep it so, once it was: a headline must not flicker from day to day. */
const STAY = 3;
/** Industries in one sentence. */
const MOST = 2;

type Theme = Pick<ThemeDefinition, "slug" | "word" | "tickers">;

function crowded(
  top: readonly DayRow[],
  earlier: readonly (readonly string[])[],
  themes: readonly Theme[],
): { word: string; codes: string[] }[] {
  const hits = themes
    .map((theme, order) => {
      const members = (codes: readonly string[]) => codes.filter((code) => theme.tickers.includes(code));
      const was = Math.max(0, ...earlier.map((codes) => members(codes).length));
      return { theme, order, codes: members(top.map(({ code }) => code)), need: was >= ENTER ? STAY : ENTER };
    })
    .sort((a, b) => b.codes.length - a.codes.length || a.order - b.order);
  const taken = new Set<string>();
  const named: { word: string; codes: string[] }[] = [];
  for (const { theme, codes: all, need } of hits) {
    // A company counts once, so that battery metals never repeats lithium.
    const codes = all.filter((code) => !taken.has(code));
    if (named.length === MOST || codes.length < need) continue;
    codes.forEach((code) => taken.add(code));
    named.push({ word: theme.word, codes });
  }
  return named;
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
  const words = named.map(({ word }) => word).join(" and ");
  return {
    headline: words
      ? `Short sellers are crowded into ${words}.`
      : "Short sellers are spread across the market.",
    named: named.flatMap(({ codes }) => codes),
  };
}
