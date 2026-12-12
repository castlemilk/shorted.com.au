// Published text predates the generator's unit fix. Restrict the erratum to
// reviewed short-interest phrases. A share price in the same story also
// fell 3.27%, so replacing bare signed numbers would corrupt price returns.
export const UNIT_CORRECTION_WEEK = "2026-W49";

const shortPhrases = [
  "1.25%, -4.67",
  "2.67%, -4.55",
  "1.25% (-4.67",
  "2.67% (-4.55",
  "9.25% (-3.27",
  "10.51% (-3.10",
  "2.29% (-2.92",
  "1.58% (+0.62",
  "7.81% (+0.74",
  "3.53% (+0.55",
  "13.46% (+0.61",
  "4.73% (+0.70",
  "16.90% (WoW -0.09",
  "16.03% (+0.50",
  "15.20% (-0.19",
  "14.52%, +0.10",
  "14.00%, +0.33",
  "13.79% (-0.01",
  "13.64% (+0.06",
  "12.39% (+0.17",
  "1.60% (WoW -0.05",
  "WoW change: -0.00",
  "short (WoW -0.18",
];

export function correctWeeklyUnits(slug: string, text: string): string {
  if (slug !== UNIT_CORRECTION_WEEK || !text) return text;
  let corrected = text
    .replace("down -8.03pp", "down 8.03 percentage points")
    .replaceAll("11.38% (-8.03%)", "11.38% (down 8.03 percentage points)")
    .replace("a single week (-8.03%)", "a single week (down 8.03 percentage points)");
  for (const phrase of shortPhrases) {
    corrected = corrected.replaceAll(phrase + "%", phrase + "pp");
  }
  return corrected;
}
