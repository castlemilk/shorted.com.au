import {
  computeDcfFairValue,
  extractReverseDcfSeed,
  solveImpliedGrowthRate,
} from "../valuation/reverse-dcf";
import { computeCashRunway } from "../valuation/cash-runway";
import {
  buildSqueezeScenarioMatrix,
  simulateShortSqueeze,
} from "../shorts/squeeze-model";
import { computeShortRegimeDistribution } from "../shorts/regime-distribution";
import type {
  StockFundamentals,
  StockFundamentalsPeriod,
} from "~/app/actions/getStockFundamentals";

function makePeriod(
  overrides: Partial<StockFundamentalsPeriod>,
): StockFundamentalsPeriod {
  return {
    periodType: "annual",
    periodEnd: "2026-06-30",
    fiscalYear: 2026,
    currency: "AUD",
    source: "test",
    fetchedAt: "2026-09-01",
    fieldSources: {},
    sourceDocumentUrl: "",
    sourceDocumentDate: "",
    revenue: 500_000_000,
    grossProfit: 200_000_000,
    operatingIncome: 100_000_000,
    ebitda: 120_000_000,
    normalizedEbitda: null,
    ebit: 100_000_000,
    interestExpense: 5_000_000,
    pretaxIncome: 95_000_000,
    taxProvision: 28_000_000,
    netIncome: 67_000_000,
    netInterestIncome: null,
    epsBasic: 0.67,
    epsDiluted: 0.65,
    sharesOutstanding: 100_000_000,
    operatingCashFlow: 95_000_000,
    capitalExpenditure: -20_000_000,
    freeCashFlow: 75_000_000,
    dividendsPaid: -30_000_000,
    shareBuybacks: 0,
    totalAssets: 800_000_000,
    totalLiabilities: 300_000_000,
    totalEquity: 500_000_000,
    cashAndEquivalents: 150_000_000,
    totalDebt: 100_000_000,
    capitalLeaseObligations: null,
    netDebt: -50_000_000,
    currentAssets: 250_000_000,
    currentLiabilities: 120_000_000,
    ...overrides,
  };
}

describe("reverse-dcf valuation engine", () => {
  it("computes fair value and solves back the exact implied growth rate", () => {
    const scenario = computeDcfFairValue({
      baseCashFlow: 75_000_000,
      netDebt: -50_000_000,
      sharesOutstanding: 100_000_000,
      growthRatePct: 8,
      waccPct: 9.1,
      terminalGrowthPct: 2.5,
    });
    expect(scenario).not.toBeNull();
    expect(scenario!.fairValuePerShare).toBeGreaterThan(10);

    const implied = solveImpliedGrowthRate({
      baseCashFlow: 75_000_000,
      netDebt: -50_000_000,
      marketCap: scenario!.equityValue,
      sharesOutstanding: 100_000_000,
      waccPct: 9.1,
      terminalGrowthPct: 2.5,
    });
    expect(implied).not.toBeNull();
    expect(Math.abs(implied! - 8)).toBeLessThan(0.05);
  });

  it("withholds EV-DCF for financials and non-AUD reporters cleanly", () => {
    const bankSeed = extractReverseDcfSeed({
      stockCode: "CBA",
      fundamentals: {
        stockCode: "CBA",
        periods: [makePeriod({})],
        growth: null,
        quality: {
          basisPeriodType: "annual",
          basisPeriodEnd: "2026-06-30",
          currency: "AUD",
          balancePeriodEnd: "2026-06-30",
          balanceCurrency: "AUD",
          balanceLagMonths: 0,
          source: "test",
          grossMarginPct: null,
          operatingMarginPct: null,
          netMarginPct: null,
          fcfMarginPct: null,
          fcfConversion: null,
          roePct: 13,
          roaPct: 1,
          netDebt: null,
          netDebtToEbitda: null,
          netDebtToEquity: null,
          currentRatio: null,
          interestCover: null,
          payoutRatioPct: 75,
          isFinancial: true,
          isProperty: false,
          operatingCashFlowDerived: false,
          notMeaningful: [],
          marketCap: 200_000_000_000,
          peRatio: 22,
          priceToBook: 3,
          priceAsOf: "2026-12-10",
          sharesAsOf: "2026-06-30",
          peEpsPeriodEnd: "2026-06-30",
          peEpsBasis: "diluted",
          valuationNote: "",
        },
        coverage: {
          status: "covered",
          lastAttemptAt: "",
          lastSuccessAt: "",
          sources: [],
        },
        latestFiling: null,
      },
      stock: { finalClose: 120, marketCap: 200_000_000_000, totalProductInIssue: 1_660_000_000 },
    });
    expect(bankSeed.unavailableReason).toMatch(/banks and insurers/i);
    expect(bankSeed.impliedGrowthPct).toBeNull();
  });
});

describe("cash-runway & dilution model", () => {
  it("computes runway months, risk tier, and annualised share dilution for cash-burning issuers", () => {
    const fundamentals: StockFundamentals = {
      stockCode: "BIO",
      periods: [
        makePeriod({
          periodType: "quarter",
          periodEnd: "2026-09-30",
          cashAndEquivalents: 30_000_000,
          totalDebt: 5_000_000,
          netDebt: -25_000_000,
          sharesOutstanding: 120_000_000,
        }),
        makePeriod({
          periodType: "annual",
          periodEnd: "2026-06-30",
          freeCashFlow: -24_000_000,
          operatingCashFlow: -20_000_000,
          cashAndEquivalents: 36_000_000,
          sharesOutstanding: 115_000_000,
        }),
        makePeriod({
          periodType: "annual",
          periodEnd: "2025-06-30",
          freeCashFlow: -18_000_000,
          sharesOutstanding: 100_000_000,
        }),
      ],
      growth: null,
      quality: null,
      coverage: { status: "covered", lastAttemptAt: "", lastSuccessAt: "", sources: [] },
      latestFiling: null,
    };

    const summary = computeCashRunway(fundamentals);
    expect(summary).not.toBeNull();
    expect(summary!.runwayMonths).toBeCloseTo(15, 1); // $30M / ($24M/12 = $2M/mo)
    expect(summary!.riskTier).toBe("elevated");
    expect(summary!.shareDilutionPct1Y).toBeGreaterThan(10);
  });
});

describe("short squeeze simulator & regime distribution", () => {
  it("simulates unwind days and scenario matrix accurately", () => {
    const res = simulateShortSqueeze({
      reportedShortPositions: 100_000_000,
      averageDailyVolume20d: 10_000_000,
      sharePriceAud: 2.5,
      shortInterestPct: 12.5,
      participationRatePct: 20,
      volumeMultiplier: 1.0,
      forcedCoverPct: 50,
    });
    expect(res).not.toBeNull();
    expect(res!.baselineDaysToCover).toBeCloseTo(10, 4);
    // 50M shares to cover / (10M * 0.20 = 2M/day) = 25 days
    expect(res!.effectiveUnwindDays).toBeCloseTo(25, 4);
    expect(res!.totalShortValueAud).toBe(250_000_000);
    expect(res!.riskTier).toBe("high");

    const matrix = buildSqueezeScenarioMatrix({
      reportedShortPositions: 100_000_000,
      averageDailyVolume20d: 10_000_000,
      sharePriceAud: 2.5,
      shortInterestPct: 12.5,
      forcedCoverPct: 50,
    });
    expect(matrix).toHaveLength(4);
  });

  it("computes percentile rank, buckets, and histogram from daily short series", () => {
    const series = Array.from({ length: 100 }, (_, i) => ({
      date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
      pct: i * 0.15, // 0.00% up to 14.85%
    }));
    const dist = computeShortRegimeDistribution(series);
    expect(dist).not.toBeNull();
    expect(dist!.observations).toBe(100);
    expect(dist!.percentileAllTime).toBeCloseTo(100, 1);
    expect(dist!.currentBucket).toBe("crowded");
    expect(dist!.histogram).toHaveLength(16);
    expect(dist!.histogram.some((b) => b.containsCurrent)).toBe(true);
  });
});
