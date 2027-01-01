import { THEMES } from "~/@/lib/themes/registry";

/** How far down the ranking a theme counts as crowded. */
export const CROWDED_TOP = 20;
/** Fewer companies than this are no crowd. */
const A_CROWD = 3;

export interface Crowded {
  /** Of /themes: "uranium". */
  slug: string;
  name: string;
  /** Its companies in the top of the ranking, most shorted first. */
  codes: string[];
}

/**
 * The themes that short sellers crowd into: those with the most companies in the top of the
 * ranking. A company counts once, in the theme that has the most of them, so that lithium and
 * battery metals do not both claim the same miners.
 */
export function crowdedThemes(stocks: readonly { code: string; pct: number }[], top = CROWDED_TOP): Crowded[] {
  let left = [...stocks].sort((a, b) => b.pct - a.pct).slice(0, top);
  const found: Crowded[] = [];
  for (;;) {
    const [best] = Object.values(THEMES)
      .map(({ slug, name, tickers }) => {
        const members = left.filter(({ code }) => tickers.includes(code));
        return { slug, name, members, sum: members.reduce((sum, { pct }) => sum + pct, 0) };
      })
      .sort((a, b) => b.members.length - a.members.length || b.sum - a.sum);
    if (!best || best.members.length < A_CROWD) return found;
    found.push({ slug: best.slug, name: best.name, codes: best.members.map(({ code }) => code) });
    left = left.filter((stock) => !best.members.includes(stock));
  }
}
