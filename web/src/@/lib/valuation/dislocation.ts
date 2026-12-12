import { industryLabel } from "~/@/lib/industry-placeholder";

export type DislocationQuadrant =
  | "squeeze-ignition"
  | "crowded-capitulation"
  | "stealth-build"
  | "cover-rally"
  | "neutral";

export interface DislocationInputStock {
  stockCode: string;
  companyName: string;
  industry: string;
  shortPct: number;
  shortPctChange4w: number;
  latestPrice: number;
  priceChange1m: number;
  daysToCover: number;
  squeezeScore: number;
  divergenceScore: number;
  marketCap: number;
}

export interface DislocationRow extends DislocationInputStock {
  industryDisplay: string;
  quadrant: DislocationQuadrant;
  quadrantLabel: string;
  /** Composite dislocation intensity (higher = stronger tension between short book & price/liquidity). */
  dislocationScore: number;
}

export interface SectorDislocationSummary {
  industry: string;
  stockCount: number;
  avgShortPct: number;
  avgPriceChange1m: number;
  avgDaysToCover: number;
  squeezeIgnitionCount: number;
  crowdedCount: number;
}

export const QUADRANT_META: Record<
  DislocationQuadrant,
  { label: string; shortDesc: string }
> = {
  "squeeze-ignition": {
    label: "Squeeze Ignition",
    shortDesc: "≥5% short interest while 1m price rallies ≥+5% (shorts underwater)",
  },
  "crowded-capitulation": {
    label: "Crowded Sell-Off",
    shortDesc: "≥5% short interest with 1m price down ≤-5% (shorts in profit)",
  },
  "stealth-build": {
    label: "Stealth Short Build",
    shortDesc: "4w short interest rising ≥+0.5pp without a breakdown in price",
  },
  "cover-rally": {
    label: "Active Short Covering",
    shortDesc: "4w short interest falling ≤-0.5pp alongside positive 1m price action",
  },
  neutral: {
    label: "Balanced / Watch",
    shortDesc: "Active short positioning without an extreme 1m dislocation",
  },
};

export function classifyDislocationQuadrant(
  stock: Pick<
    DislocationInputStock,
    "shortPct" | "shortPctChange4w" | "priceChange1m"
  >,
): DislocationQuadrant {
  if (stock.shortPct >= 5 && stock.priceChange1m >= 5) {
    return "squeeze-ignition";
  }
  if (stock.shortPct >= 5 && stock.priceChange1m <= -5) {
    return "crowded-capitulation";
  }
  if (stock.shortPctChange4w <= -0.5 && stock.priceChange1m > 0) {
    return "cover-rally";
  }
  if (stock.shortPctChange4w >= 0.5 && stock.priceChange1m >= -5) {
    return "stealth-build";
  }
  return "neutral";
}

export function computeDislocationScore(
  stock: Pick<
    DislocationInputStock,
    "shortPct" | "priceChange1m" | "daysToCover" | "squeezeScore" | "divergenceScore"
  >,
): number {
  const baseTension =
    stock.shortPct * 2.2 +
    Math.min(15, Math.max(0, stock.daysToCover)) * 2.5 +
    Math.min(40, Math.abs(stock.priceChange1m)) * 0.9;
  const signalBoost = Math.max(stock.squeezeScore, stock.divergenceScore) * 0.35;
  return Number(Math.min(100, Math.max(0, baseTension + signalBoost)).toFixed(1));
}

export function buildDislocationRows(
  stocks: readonly DislocationInputStock[],
): DislocationRow[] {
  const byCode = new Map<string, DislocationInputStock>();
  for (const s of stocks) {
    const code = s.stockCode.trim().toUpperCase();
    if (!code || !Number.isFinite(s.shortPct) || s.shortPct <= 0) continue;
    const prev = byCode.get(code);
    if (!prev || s.squeezeScore > prev.squeezeScore) {
      byCode.set(code, { ...s, stockCode: code });
    }
  }

  return Array.from(byCode.values())
    .map((s) => {
      const quadrant = classifyDislocationQuadrant(s);
      const industryDisplay = industryLabel(s.industry) ?? "Unclassified";
      return {
        ...s,
        industryDisplay,
        quadrant,
        quadrantLabel: QUADRANT_META[quadrant].label,
        dislocationScore: computeDislocationScore(s),
      };
    })
    .sort((a, b) => b.dislocationScore - a.dislocationScore || b.shortPct - a.shortPct);
}

export function summarizeSectorDislocations(
  rows: readonly DislocationRow[],
): SectorDislocationSummary[] {
  const groups = new Map<string, DislocationRow[]>();
  for (const row of rows) {
    const list = groups.get(row.industryDisplay) ?? [];
    list.push(row);
    groups.set(row.industryDisplay, list);
  }

  return Array.from(groups.entries())
    .map(([industry, list]) => {
      const count = list.length;
      const avgShortPct = list.reduce((s, r) => s + r.shortPct, 0) / count;
      const avgPriceChange1m = list.reduce((s, r) => s + r.priceChange1m, 0) / count;
      const dtcRows = list.filter((r) => r.daysToCover > 0);
      const avgDaysToCover =
        dtcRows.length > 0
          ? dtcRows.reduce((s, r) => s + r.daysToCover, 0) / dtcRows.length
          : 0;
      const squeezeIgnitionCount = list.filter(
        (r) => r.quadrant === "squeeze-ignition",
      ).length;
      const crowdedCount = list.filter((r) => r.shortPct >= 5).length;

      return {
        industry,
        stockCount: count,
        avgShortPct,
        avgPriceChange1m,
        avgDaysToCover,
        squeezeIgnitionCount,
        crowdedCount,
      };
    })
    .sort(
      (a, b) =>
        b.squeezeIgnitionCount - a.squeezeIgnitionCount ||
        b.avgShortPct - a.avgShortPct,
    );
}
