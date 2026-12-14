import { getLatestRbaCashRate } from "~/app/actions/getLatestRbaCashRate";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { DEFAULT_RBA_CASH_RATE_PCT } from "~/@/lib/valuation/reverse-dcf";
import { type PortfolioStockReference } from "~/@/lib/valuation/portfolio-stress";
import { type DislocationInputStock } from "~/@/lib/valuation/dislocation";

export type CalculatorTabId = "squeeze" | "dcf" | "portfolio" | "dislocation";

export interface CalculatorPageData {
  rbaRatePct: number;
  rbaAsOf: string | null;
  portfolioReferences: PortfolioStockReference[];
  portfolioAsOf: string | null;
  dislocationStocks: DislocationInputStock[];
}

export async function loadCalculatorData(): Promise<CalculatorPageData> {
  const [rba, topData, squeezeResp, divergenceResp] = await Promise.all([
    getLatestRbaCashRate().catch(() => null),
    getTopPageData("3m", 100).catch(() => null),
    getBattlegrounds(BattlegroundView.SQUEEZE, 50, 0).catch(() => null),
    getBattlegrounds(BattlegroundView.DIVERGENCE, 50, 0).catch(() => null),
  ]);
  const rbaRatePct = rba?.ratePct ?? DEFAULT_RBA_CASH_RATE_PCT;
  const rbaAsOf = rba?.asOf ?? null;

  const squeezeRows = squeezeResp ? toBattlegroundRows(squeezeResp.stocks) : [];
  const divergenceRows = divergenceResp
    ? toBattlegroundRows(divergenceResp.stocks)
    : [];

  const refMap = new Map<string, PortfolioStockReference>();
  for (const s of topData?.timeSeries ?? []) {
    const code = s.productCode.toUpperCase();
    refMap.set(code, {
      code,
      name: s.name || code,
      shortPct: s.latestShortPosition,
    });
  }
  for (const row of [...squeezeRows, ...divergenceRows]) {
    const code = row.stockCode.toUpperCase();
    const prev = refMap.get(code);
    refMap.set(code, {
      code,
      name: row.companyName.length > 0 ? row.companyName : (prev?.name ?? code),
      shortPct: row.shortPct > 0 ? row.shortPct : (prev?.shortPct ?? 0),
      shortPctChange4w: row.shortPctChange4w,
      daysToCover: row.daysToCover > 0 ? row.daysToCover : null,
    });
  }

  const portfolioReferences = Array.from(refMap.values());
  const portfolioAsOf = topData?.lastUpdated?.slice(0, 10) ?? null;

  const dislocationStocks: DislocationInputStock[] = [
    ...squeezeRows,
    ...divergenceRows,
  ].map((row) => ({
    stockCode: row.stockCode,
    companyName: row.companyName || row.stockCode,
    industry: row.industry,
    shortPct: row.shortPct,
    shortPctChange4w: row.shortPctChange4w,
    latestPrice: row.latestPrice,
    priceChange1m: row.priceChange1m,
    daysToCover: row.daysToCover,
    squeezeScore: row.squeezeScore,
    divergenceScore: row.divergenceScore,
    marketCap: row.marketCap,
  }));

  return {
    rbaRatePct,
    rbaAsOf,
    portfolioReferences,
    portfolioAsOf,
    dislocationStocks,
  };
}
