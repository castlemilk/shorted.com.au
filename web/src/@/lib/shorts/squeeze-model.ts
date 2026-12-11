export type SqueezeRiskTier = "low" | "moderate" | "elevated" | "high";

export interface SqueezeSimulationInputs {
  /** Number of reported shares sold short (ASIC). */
  reportedShortPositions: number;
  /** 20-session average daily volume in shares. */
  averageDailyVolume20d: number;
  /** Latest closing share price in AUD (optional, used for dollar pressure). */
  sharePriceAud: number;
  /** Current reported short interest (% of issued capital). */
  shortInterestPct: number;
  /** Share of daily market volume shorts can realistically absorb (default 20%). */
  participationRatePct: number;
  /** Daily volume multiplier during an unwind event (e.g. 0.5x to 5x). */
  volumeMultiplier: number;
  /** Fraction of the short book forced to cover (default 50%). */
  forcedCoverPct: number;
}

export interface SqueezeSimulationResult {
  /** Theoretical raw Days-to-Cover at 100% of ADV. */
  baselineDaysToCover: number;
  /** Shares that must be repurchased under the forced-cover assumption. */
  sharesToCover: number;
  /** Realistic trading sessions required given participation & volume surge. */
  effectiveUnwindDays: number;
  /** Total dollar value of the entire reported short book (AUD). */
  totalShortValueAud: number;
  /** Dollar value of the forced-cover tranche (AUD). */
  forcedCoverValueAud: number;
  /** Estimated daily buying pressure during the unwind (AUD/day). */
  dailyBuyPressureAud: number;
  riskTier: SqueezeRiskTier;
}

export interface SqueezeScenarioRow {
  label: string;
  participationRatePct: number;
  volumeMultiplier: number;
  effectiveUnwindDays: number;
  riskTier: SqueezeRiskTier;
}

function classifySqueezeRisk(
  effectiveUnwindDays: number,
  shortInterestPct: number,
): SqueezeRiskTier {
  if (effectiveUnwindDays >= 20 || (effectiveUnwindDays >= 12 && shortInterestPct >= 10)) {
    return "high";
  }
  if (effectiveUnwindDays >= 10 || (effectiveUnwindDays >= 6 && shortInterestPct >= 7)) {
    return "elevated";
  }
  if (effectiveUnwindDays >= 4 || shortInterestPct >= 4) {
    return "moderate";
  }
  return "low";
}

export function simulateShortSqueeze(
  inputs: SqueezeSimulationInputs,
): SqueezeSimulationResult | null {
  const sharesShort = Math.max(0, inputs.reportedShortPositions);
  const adv = Math.max(0, inputs.averageDailyVolume20d);
  const participation = Math.min(100, Math.max(1, inputs.participationRatePct)) / 100;
  const volMult = Math.min(20, Math.max(0.1, inputs.volumeMultiplier));
  const forcedFrac = Math.min(100, Math.max(1, inputs.forcedCoverPct)) / 100;
  const price = Math.max(0, inputs.sharePriceAud);

  if (sharesShort <= 0 || adv <= 0) {
    return null;
  }

  const baselineDaysToCover = sharesShort / adv;
  const sharesToCover = sharesShort * forcedFrac;
  const absorbableSharesPerDay = adv * volMult * participation;
  const effectiveUnwindDays = sharesToCover / absorbableSharesPerDay;

  const totalShortValueAud = sharesShort * price;
  const forcedCoverValueAud = sharesToCover * price;
  const dailyBuyPressureAud = absorbableSharesPerDay * price;

  return {
    baselineDaysToCover,
    sharesToCover,
    effectiveUnwindDays,
    totalShortValueAud,
    forcedCoverValueAud,
    dailyBuyPressureAud,
    riskTier: classifySqueezeRisk(effectiveUnwindDays, inputs.shortInterestPct),
  };
}

export function buildSqueezeScenarioMatrix(
  base: Omit<SqueezeSimulationInputs, "participationRatePct" | "volumeMultiplier">,
): SqueezeScenarioRow[] {
  const presets = [
    { label: "Orderly exit (15% of normal ADV)", participationRatePct: 15, volumeMultiplier: 1.0 },
    { label: "Active cover (25% of 1.5× ADV)", participationRatePct: 25, volumeMultiplier: 1.5 },
    { label: "Catalyst rush (35% of 3× ADV)", participationRatePct: 35, volumeMultiplier: 3.0 },
    { label: "Dry liquidity (10% of 0.5× ADV)", participationRatePct: 10, volumeMultiplier: 0.5 },
  ];

  return presets.flatMap((preset) => {
    const result = simulateShortSqueeze({
      ...base,
      participationRatePct: preset.participationRatePct,
      volumeMultiplier: preset.volumeMultiplier,
    });
    if (!result) return [];
    return [
      {
        label: preset.label,
        participationRatePct: preset.participationRatePct,
        volumeMultiplier: preset.volumeMultiplier,
        effectiveUnwindDays: result.effectiveUnwindDays,
        riskTier: result.riskTier,
      },
    ];
  });
}
