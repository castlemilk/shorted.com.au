import { useEffect, useState } from "react";
import type { HomeRow } from "~/@/lib/uplift/home-shorts";
import type { FindTheme } from "./themes";

/** What the search knows before anything is asked: the most shorted hundred, and the themes. */
export interface FindStart {
  ranked: readonly HomeRow[];
  themes: readonly FindTheme[];
}
export const NOTHING_YET: FindStart = { ranked: [], themes: [] };

/** A page that stays open for a day asks again. */
const FRESH_MS = 10 * 60_000;
let kept: { at: number; start: FindStart } | null = null;

async function loadStart(): Promise<FindStart> {
  const [ranked, themes] = await Promise.all([
    Promise.all([import("../home/load-rows"), import("~/@/lib/uplift/home-day")])
      .then(([{ loadRows }, { KNOWN_INCOMPLETE }]) => loadRows("3m", 100, 0, false, KNOWN_INCOMPLETE))
      .catch(() => []),
    import("./themes").then(({ FIND_THEMES }) => FIND_THEMES).catch(() => []),
  ]);
  const start = { ranked, themes };
  // Half an answer is shown, and asked for again the next time.
  if (ranked.length > 0 && themes.length > 0) kept = { at: Date.now(), start };
  return start;
}

/** Read the first time the search opens. Everything typed works without it. */
export function useFindStart(open: boolean): FindStart {
  const [start, setStart] = useState(NOTHING_YET);
  useEffect(() => {
    if (!open) return;
    if (kept && Date.now() - kept.at < FRESH_MS) {
      setStart(kept.start);
      return;
    }
    let here = true;
    void loadStart().then((next) => here && setStart(next));
    return () => {
      here = false;
    };
  }, [open]);
  return start;
}
