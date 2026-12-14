import type {
  StockFundamentals,
  StockFundamentalsPeriod,
} from "~/app/actions/getStockFundamentals";

export type RunwayRiskTier =
  | "self-funding"
  | "comfortable"
  | "watch"
  | "elevated"
  | "critical"
  | "unavailable";

export interface CashRunwaySummary {
  currency: string;
  cashAndEquivalents: number | null;
  cashAsOf: string | null;
  totalDebt: number | null;
  netCash: number | null; // positive = net cash, negative = net debt
  trailingAnnualBurn: number | null; // positive number = annual cash outflow; <=0 means cash-generative
  burnBasisLabel: string | null;
  runwayMonths: number | null; // null when self-funding or unavailable
  riskTier: RunwayRiskTier;
  shareDilutionPct1Y: number | null; // positive = shares increased (dilution), negative = net buyback
  shareDilutionSpanYears: number | null;
  latestShares: number | null;
  isFinancial: boolean;
}

function newestWith<T>(
  periods: StockFundamentalsPeriod[],
  pick: (p: StockFundamentalsPeriod) => T | null,
): { period: StockFundamentalsPeriod; value: T } | null {
  const sorted = [...periods].sort((a, b) =>
    b.periodEnd.localeCompare(a.periodEnd),
  );
  for (const period of sorted) {
    const value = pick(period);
    if (value !== null) {
      return { period, value };
    }
  }
  return null;
}

/**
 * Computes cash runway, balance-sheet liquidity, and historical share dilution
 * from `StockFundamentals` (including quarterly/half-year balance snapshots).
 */
export function computeCashRunway(
  fundamentals: StockFundamentals | null,
): CashRunwaySummary | null {
  if (!fundamentals || fundamentals.periods.length === 0) return null;

  const isFinancial = fundamentals.quality?.isFinancial ?? false;
  const periods = fundamentals.periods;

  const cashEntry = newestWith(periods, (p) => p.cashAndEquivalents);
  const debtEntry = newestWith(periods, (p) => p.totalDebt);
  const rawCurrency =
    cashEntry?.period.currency ??
    fundamentals.quality?.balanceCurrency ??
    fundamentals.quality?.currency ??
    "AUD";
  const currency = (rawCurrency.trim().length > 0 ? rawCurrency : "AUD").toUpperCase();

  const cashAndEquivalents = cashEntry?.value ?? null;
  const totalDebt = debtEntry?.value ?? null;
  const netCash =
    cashAndEquivalents !== null && totalDebt !== null
      ? cashAndEquivalents - totalDebt
      : fundamentals.quality?.netDebt != null
        ? -fundamentals.quality.netDebt
        : null;

  // Prefer TTM or Annual FCF / OCF for annualised cash burn
  const flowPeriods = periods
    .filter((p) => p.periodType === "ttm" || p.periodType === "annual")
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  const primaryFlow = flowPeriods[0] ?? null;

  let trailingAnnualBurn: number | null = null;
  let burnBasisLabel: string | null = null;
  if (primaryFlow) {
    if (primaryFlow.freeCashFlow !== null) {
      trailingAnnualBurn = -primaryFlow.freeCashFlow;
      burnBasisLabel =
        primaryFlow.periodType === "ttm" ? "TTM free cash flow" : "FY free cash flow";
    } else if (primaryFlow.operatingCashFlow !== null) {
      trailingAnnualBurn = -primaryFlow.operatingCashFlow;
      burnBasisLabel =
        primaryFlow.periodType === "ttm"
          ? "TTM operating cash flow"
          : "FY operating cash flow";
    }
  }

  let runwayMonths: number | null = null;
  let riskTier: RunwayRiskTier = "unavailable";

  if (!isFinancial && trailingAnnualBurn !== null) {
    if (trailingAnnualBurn <= 0) {
      riskTier = "self-funding";
    } else if (cashAndEquivalents !== null && cashAndEquivalents >= 0) {
      const monthlyBurn = trailingAnnualBurn / 12;
      runwayMonths = monthlyBurn > 0 ? cashAndEquivalents / monthlyBurn : null;
      if (runwayMonths === null) {
        riskTier = "unavailable";
      } else if (runwayMonths < 9) {
        riskTier = "critical";
      } else if (runwayMonths < 18) {
        riskTier = "elevated";
      } else if (runwayMonths < 30) {
        riskTier = "watch";
      } else {
        riskTier = "comfortable";
      }
    }
  }

  // Share count dilution across annual periods (oldest vs newest, annualised)
  const shareSnapshots = periods
    .filter(
      (p) =>
        (p.periodType === "annual" || p.periodType === "half" || p.periodType === "quarter") &&
        p.sharesOutstanding !== null &&
        p.sharesOutstanding > 0,
    )
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));

  const latestShares = shareSnapshots[0]?.sharesOutstanding ?? null;
  let shareDilutionPct1Y: number | null = null;
  let shareDilutionSpanYears: number | null = null;

  if (shareSnapshots.length >= 2) {
    const newest = shareSnapshots[0]!;
    // Find a snapshot ~1 year earlier (or the closest >= 9 months prior)
    const newestMs = Date.parse(newest.periodEnd);
    const prior = shareSnapshots.find((p) => {
      const diffDays = (newestMs - Date.parse(p.periodEnd)) / 86_400_000;
      return diffDays >= 270;
    });
    if (prior?.sharesOutstanding && newest.sharesOutstanding) {
      const years = Math.max(
        0.75,
        (newestMs - Date.parse(prior.periodEnd)) / (365.25 * 86_400_000),
      );
      const ratio = newest.sharesOutstanding / prior.sharesOutstanding;
      shareDilutionPct1Y = (Math.pow(ratio, 1 / years) - 1) * 100;
      shareDilutionSpanYears = Number(years.toFixed(1));
    }
  }

  if (
    cashAndEquivalents === null &&
    trailingAnnualBurn === null &&
    shareDilutionPct1Y === null
  ) {
    return null;
  }

  return {
    currency,
    cashAndEquivalents,
    cashAsOf: cashEntry?.period.periodEnd ?? null,
    totalDebt,
    netCash,
    trailingAnnualBurn,
    burnBasisLabel,
    runwayMonths,
    riskTier,
    shareDilutionPct1Y,
    shareDilutionSpanYears,
    latestShares,
    isFinancial,
  };
}
