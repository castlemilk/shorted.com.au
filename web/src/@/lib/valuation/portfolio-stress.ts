export interface PortfolioStockReference {
  code: string;
  name?: string;
  shortPct: number;
  shortPctChange4w?: number | null;
  daysToCover?: number | null;
  industry?: string | null;
}

export interface PortfolioHoldingInput {
  code: string;
  weight: number;
  customShortPct?: number;
  customDaysToCover?: number;
}

export type HoldingCrowdingTier = "low" | "moderate" | "elevated" | "crowded";
export type PortfolioRiskTier = "low" | "moderate" | "elevated" | "high";

export interface PortfolioHoldingAnalysis {
  code: string;
  name: string;
  rawWeight: number;
  normalizedWeightPct: number;
  shortPct: number;
  shortPctChange4w: number | null;
  daysToCover: number | null;
  industry: string | null;
  isLiveMatched: boolean;
  crowdingTier: HoldingCrowdingTier;
  weightedShortContribution: number;
}

export interface PortfolioStressResult {
  holdings: PortfolioHoldingAnalysis[];
  totalWeight: number;
  weightedShortPct: number;
  crowded5PctWeight: number;
  crowded10PctWeight: number;
  weightedDaysToCover: number | null;
  maxDaysToCover: number | null;
  highestShortHolding: PortfolioHoldingAnalysis | null;
  riskTier: PortfolioRiskTier;
  crowdedShockPct: number;
  /** Estimated portfolio return impact (in %) if holdings >= 5% shorted move by `crowdedShockPct`. */
  crowdedShockImpactPct: number;
  matchedCount: number;
}

export interface PortfolioPreset {
  id: string;
  label: string;
  description: string;
  holdings: PortfolioHoldingInput[];
}

export const PORTFOLIO_PRESETS: readonly PortfolioPreset[] = [
  {
    id: "lithium-squeeze",
    label: "Lithium & Battery Basket",
    description: "Heavily shorted ASX battery-materials & critical-minerals names",
    holdings: [
      { code: "PLS", weight: 30 },
      { code: "LTR", weight: 25 },
      { code: "MIN", weight: 20 },
      { code: "IGO", weight: 15 },
      { code: "BOE", weight: 10 },
    ],
  },
  {
    id: "asx-core",
    label: "ASX Large-Cap Core",
    description: "Blue-chip banks, iron ore & supermarkets benchmark",
    holdings: [
      { code: "BHP", weight: 25 },
      { code: "CBA", weight: 25 },
      { code: "CSL", weight: 20 },
      { code: "WES", weight: 15 },
      { code: "WOW", weight: 15 },
    ],
  },
  {
    id: "retail-cyclicals",
    label: "ASX Retail & Consumer",
    description: "Discretionary retail names sensitive to RBA rates & short crowding",
    holdings: [
      { code: "JBH", weight: 25 },
      { code: "HVN", weight: 25 },
      { code: "SUL", weight: 20 },
      { code: "DMP", weight: 15 },
      { code: "FLT", weight: 15 },
    ],
  },
  {
    id: "uranium-energy",
    label: "Uranium & Energy",
    description: "High-beta ASX uranium & energy short-flow watch",
    holdings: [
      { code: "PDN", weight: 30 },
      { code: "BOE", weight: 25 },
      { code: "DYL", weight: 20 },
      { code: "LOT", weight: 15 },
      { code: "WDS", weight: 10 },
    ],
  },
];

const TICKER_RE = /^[A-Z0-9]{2,5}$/;

export function normalizeTicker(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/\.AX$/i, "");
  return TICKER_RE.test(cleaned) ? cleaned : null;
}

/**
 * Parse pasted holdings text in flexible formats:
 * - "PLS 25\nBHP 30\nCBA 45"
 * - "PLS:25, BHP:30, CBA:45"
 * - CSV "Ticker,Weight\nPLS,25%\nBHP,$30000"
 */
export function parseHoldingsText(input: string): PortfolioHoldingInput[] {
  const merged = new Map<string, number>();
  // Split on newlines or semicolons first; handle inline "A:20, B:30" too
  const tokens = input
    .split(/[\r\n;]+/)
    .flatMap((line) => {
      const trimmed = line.trim();
      if (!trimmed) return [];
      // If a single line has multiple "CODE:NUM" or "CODE NUM" comma-separated entries
      if (trimmed.includes(":") && trimmed.includes(",")) {
        return trimmed.split(",");
      }
      return [trimmed];
    });

  for (const rawLine of tokens) {
    const line = rawLine.trim();
    if (!line) continue;
    // Skip header lines like "Ticker,Weight" or "Code Weight"
    if (/^(ticker|code|symbol|stock)\b/i.test(line)) continue;

    const parts = line
      .split(/[\s,:\t]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) continue;

    const code = normalizeTicker(parts[0]!);
    if (!code) continue;

    let weight = 1;
    if (parts.length >= 2) {
      const numStr = parts[1]!.replace(/[$,%]/g, "");
      const parsed = Number(numStr);
      if (Number.isFinite(parsed) && parsed > 0) {
        weight = parsed;
      } else {
        continue;
      }
    }

    merged.set(code, (merged.get(code) ?? 0) + weight);
  }

  return Array.from(merged.entries()).map(([code, weight]) => ({
    code,
    weight,
  }));
}

export function encodePortfolioQuery(
  holdings: readonly PortfolioHoldingInput[],
): string {
  return holdings
    .filter((h) => h.weight > 0 && normalizeTicker(h.code) !== null)
    .slice(0, 30)
    .map((h) => {
      const code = normalizeTicker(h.code)!;
      const rounded = Number(h.weight.toFixed(2));
      return `${code}:${rounded}`;
    })
    .join(",");
}

export function decodePortfolioQuery(
  raw: string | null | undefined,
): PortfolioHoldingInput[] {
  if (!raw || raw.length > 600) return [];
  const merged = new Map<string, number>();
  for (const item of raw.split(",")) {
    const [rawCode, rawWeight] = item.split(":");
    if (!rawCode) continue;
    const code = normalizeTicker(rawCode);
    if (!code) continue;
    const weight = rawWeight !== undefined ? Number(rawWeight) : 1;
    if (!Number.isFinite(weight) || weight <= 0) continue;
    merged.set(code, (merged.get(code) ?? 0) + weight);
  }
  return Array.from(merged.entries())
    .slice(0, 30)
    .map(([code, weight]) => ({ code, weight }));
}

export function classifyHoldingCrowding(shortPct: number): HoldingCrowdingTier {
  if (shortPct >= 10) return "crowded";
  if (shortPct >= 5) return "elevated";
  if (shortPct >= 2) return "moderate";
  return "low";
}

export function classifyPortfolioRisk(
  weightedShortPct: number,
  crowded5PctWeight: number,
  weightedDtc: number | null,
): PortfolioRiskTier {
  if (
    weightedShortPct >= 8 ||
    crowded5PctWeight >= 55 ||
    (weightedDtc !== null && weightedDtc >= 8)
  ) {
    return "high";
  }
  if (
    weightedShortPct >= 4.5 ||
    crowded5PctWeight >= 30 ||
    (weightedDtc !== null && weightedDtc >= 5)
  ) {
    return "elevated";
  }
  if (weightedShortPct >= 2 || crowded5PctWeight >= 10) {
    return "moderate";
  }
  return "low";
}

export function analyzePortfolioShortRisk(
  inputs: readonly PortfolioHoldingInput[],
  referenceByCode: ReadonlyMap<string, PortfolioStockReference>,
  crowdedShockPct = 20,
): PortfolioStressResult {
  const validInputs = inputs.filter(
    (h) => Number.isFinite(h.weight) && h.weight > 0 && normalizeTicker(h.code) !== null,
  );
  const totalWeight = validInputs.reduce((sum, h) => sum + h.weight, 0);

  if (validInputs.length === 0 || totalWeight <= 0) {
    return {
      holdings: [],
      totalWeight: 0,
      weightedShortPct: 0,
      crowded5PctWeight: 0,
      crowded10PctWeight: 0,
      weightedDaysToCover: null,
      maxDaysToCover: null,
      highestShortHolding: null,
      riskTier: "low",
      crowdedShockPct,
      crowdedShockImpactPct: 0,
      matchedCount: 0,
    };
  }

  let weightedShortPct = 0;
  let crowded5PctWeight = 0;
  let crowded10PctWeight = 0;
  let dtcNumerator = 0;
  let dtcWeightDenominator = 0;
  let maxDaysToCover: number | null = null;
  let matchedCount = 0;

  const holdings: PortfolioHoldingAnalysis[] = validInputs.map((item) => {
    const code = normalizeTicker(item.code)!;
    const ref = referenceByCode.get(code);
    const isLiveMatched = Boolean(ref);
    if (isLiveMatched) matchedCount += 1;

    const normalizedWeightPct = (item.weight / totalWeight) * 100;
    const weightFrac = item.weight / totalWeight;
    const shortPct = Math.max(
      0,
      item.customShortPct !== undefined && Number.isFinite(item.customShortPct)
        ? item.customShortPct
        : (ref?.shortPct ?? 0),
    );
    const daysToCover =
      item.customDaysToCover !== undefined && Number.isFinite(item.customDaysToCover)
        ? item.customDaysToCover
        : (ref?.daysToCover ?? null);

    const weightedShortContribution = weightFrac * shortPct;
    weightedShortPct += weightedShortContribution;

    if (shortPct >= 5) crowded5PctWeight += normalizedWeightPct;
    if (shortPct >= 10) crowded10PctWeight += normalizedWeightPct;

    if (daysToCover !== null && Number.isFinite(daysToCover) && daysToCover > 0) {
      dtcNumerator += weightFrac * daysToCover;
      dtcWeightDenominator += weightFrac;
      if (maxDaysToCover === null || daysToCover > maxDaysToCover) {
        maxDaysToCover = daysToCover;
      }
    }

    return {
      code,
      name: ref?.name && ref.name.trim().length > 0 ? ref.name : code,
      rawWeight: item.weight,
      normalizedWeightPct,
      shortPct,
      shortPctChange4w: ref?.shortPctChange4w ?? null,
      daysToCover,
      industry: ref?.industry ?? null,
      isLiveMatched,
      crowdingTier: classifyHoldingCrowding(shortPct),
      weightedShortContribution,
    };
  });

  holdings.sort((a, b) => b.shortPct - a.shortPct || b.normalizedWeightPct - a.normalizedWeightPct);

  const weightedDaysToCover =
    dtcWeightDenominator > 0 ? dtcNumerator / dtcWeightDenominator : null;
  const highestShortHolding = holdings[0] ?? null;
  const riskTier = classifyPortfolioRisk(
    weightedShortPct,
    crowded5PctWeight,
    weightedDaysToCover,
  );
  const crowdedShockImpactPct = (crowded5PctWeight / 100) * crowdedShockPct;

  return {
    holdings,
    totalWeight,
    weightedShortPct,
    crowded5PctWeight,
    crowded10PctWeight,
    weightedDaysToCover,
    maxDaysToCover,
    highestShortHolding,
    riskTier,
    crowdedShockPct,
    crowdedShockImpactPct,
    matchedCount,
  };
}

export function buildPortfolioMarkdownReport(
  result: PortfolioStressResult,
  asOf?: string | null,
): string {
  const lines = [
    `# ASX Portfolio Short-Exposure Report${asOf ? ` (ASIC as of ${asOf})` : ""}`,
    "",
    `- **Risk Tier:** ${result.riskTier.toUpperCase()}`,
    `- **Weighted Short Interest:** ${result.weightedShortPct.toFixed(2)}%`,
    `- **Crowded Exposure (≥5% short):** ${result.crowded5PctWeight.toFixed(1)}%`,
    `- **High-Crowding Exposure (≥10% short):** ${result.crowded10PctWeight.toFixed(1)}%`,
    `- **Weighted Days-to-Cover:** ${result.weightedDaysToCover !== null ? `${result.weightedDaysToCover.toFixed(1)}d` : "N/A"}`,
    `- **Crowded Shock (${result.crowdedShockPct >= 0 ? "+" : ""}${result.crowdedShockPct}% on ≥5% shorted):** ${result.crowdedShockImpactPct >= 0 ? "+" : ""}${result.crowdedShockImpactPct.toFixed(2)}% portfolio impact`,
    "",
    "| Ticker | Name | Weight (%) | Short (%) | DTC (d) | Risk Tier | Source |",
    "| --- | --- | ---: | ---: | ---: | --- | --- |",
    ...result.holdings.map(
      (h) =>
        `| ${h.code} | ${h.name} | ${h.normalizedWeightPct.toFixed(1)}% | ${h.shortPct.toFixed(2)}% | ${h.daysToCover !== null ? h.daysToCover.toFixed(1) : "—"} | ${h.crowdingTier} | ${h.isLiveMatched ? "ASIC live" : "Custom/unmatched"} |`,
    ),
    "",
    "_Generated by Shorted.com.au from official ASIC T+4 short position data. General information only; not financial advice._",
  ];
  return lines.join("\n");
}

export function buildPortfolioCsvReport(result: PortfolioStressResult): string {
  const header = "ticker,name,weight_pct,short_pct,days_to_cover,crowding_tier,source";
  const rows = result.holdings.map((h) => {
    const safeName = `"${h.name.replace(/"/g, '""')}"`;
    return [
      h.code,
      safeName,
      h.normalizedWeightPct.toFixed(2),
      h.shortPct.toFixed(2),
      h.daysToCover !== null ? h.daysToCover.toFixed(2) : "",
      h.crowdingTier,
      h.isLiveMatched ? "asic_live" : "custom",
    ].join(",");
  });
  return [header, ...rows].join("\n");
}
