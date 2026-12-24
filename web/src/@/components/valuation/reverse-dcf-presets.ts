/** The scenario the reverse-DCF model opens on, and its three ready-made ones. */

/** The growth the price implies, to the nearest half and inside the slider; 6 when unsolved. */
export function initialScenarioGrowth(impliedGrowthPct: number | null): number {
  return impliedGrowthPct !== null
    ? Math.max(-15, Math.min(35, Math.round(impliedGrowthPct * 2) / 2))
    : 6;
}

/** Growth (`g`) and discount rate (`w`), in percent. */
export function reverseDcfPresets(
  impliedGrowthPct: number | null,
  defaultWaccPct: number,
): { label: "Bear" | "Market-implied" | "Bull"; g: number; w: number }[] {
  const implied = impliedGrowthPct ?? 6;
  return [
    { label: "Bear", g: Math.max(-10, implied - 6), w: Math.min(14, defaultWaccPct + 1.5) },
    { label: "Market-implied", g: implied, w: defaultWaccPct },
    { label: "Bull", g: Math.min(30, implied + 5), w: Math.max(7.5, defaultWaccPct - 0.75) },
  ];
}
