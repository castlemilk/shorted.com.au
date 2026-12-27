import { isAud } from "~/@/lib/fundamentals/format";
import type {
  StockFundamentals,
  StockFundamentalsPeriod,
} from "~/app/actions/getStockFundamentals";
import { lastClose } from "~/@/lib/stocks/last-close";

export const DEFAULT_RBA_CASH_RATE_PCT = 4.1;
export const DEFAULT_EQUITY_RISK_PREMIUM_PCT = 5.0;
export const DEFAULT_TERMINAL_GROWTH_PCT = 2.5;
export const PROJECTION_YEARS = 10;

export type CashFlowMetricLabel =
  | "Free cash flow"
  | "Operating cash flow"
  | "Operating income (EBIT)";

export interface ReverseDcfSeed {
  stockCode: string;
  currency: string;
  isAudCurrency: boolean;
  isFinancial: boolean;
  isProperty: boolean;
  sharePriceAud: number | null;
  marketCapAud: number | null;
  sharesOutstanding: number | null;
  netDebt: number;
  baseCashFlow: number | null;
  baseCashFlowLabel: CashFlowMetricLabel | null;
  baseRevenue: number | null;
  basisPeriodEnd: string | null;
  rbaCashRatePct: number;
  rbaAsOf: string | null;
  defaultWaccPct: number;
  defaultTerminalGrowthPct: number;
  impliedGrowthPct: number | null;
  /** Human-readable reason if the model cannot run automatically for this company. */
  unavailableReason: string | null;
}

export interface DcfScenarioInputs {
  baseCashFlow: number;
  netDebt: number;
  sharesOutstanding: number;
  growthRatePct: number;
  waccPct: number;
  terminalGrowthPct: number;
  years?: number;
}

export interface DcfScenarioResult {
  enterpriseValue: number;
  equityValue: number;
  fairValuePerShare: number;
  pvExplicitCashFlows: number;
  pvTerminalValue: number;
  terminalSharePct: number;
}

export interface DcfSensitivityCell {
  waccPct: number;
  terminalGrowthPct: number;
  fairValuePerShare: number | null;
  upsidePct: number | null;
  isActive: boolean;
}

export interface DcfSensitivityMatrix {
  waccSteps: number[];
  terminalGrowthSteps: number[];
  rows: DcfSensitivityCell[][];
}

const WACC_OFFSETS = [-1.5, -0.75, 0, 0.75, 1.5] as const;
const TG_OFFSETS = [-1.0, -0.5, 0, 0.5, 1.0] as const;

function clampAndRound(value: number, min: number, max: number): number {
  const clamped = Math.max(min, Math.min(max, value));
  return Math.round(clamped * 100) / 100;
}

/**
 * Builds a 5x5 WACC x Terminal Growth sensitivity matrix centered on the user's
 * current slider settings, holding the selected cash-flow growth CAGR fixed.
 */
export function buildDcfSensitivityMatrix(params: {
  seed: ReverseDcfSeed;
  growthRatePct: number;
  centerWaccPct: number;
  centerTerminalGrowthPct: number;
}): DcfSensitivityMatrix | null {
  const { seed, growthRatePct, centerWaccPct, centerTerminalGrowthPct } =
    params;
  if (
    Boolean(seed.unavailableReason) ||
    seed.baseCashFlow === null ||
    seed.sharesOutstanding === null ||
    seed.sharesOutstanding <= 0
  ) {
    return null;
  }

  const waccSteps = Array.from(
    new Set(WACC_OFFSETS.map((d) => clampAndRound(centerWaccPct + d, 6.5, 16))),
  ).sort((a, b) => a - b);

  const terminalGrowthSteps = Array.from(
    new Set(
      TG_OFFSETS.map((d) =>
        clampAndRound(centerTerminalGrowthPct + d, 0, 4.5),
      ),
    ),
  ).sort((a, b) => a - b);

  const rows: DcfSensitivityCell[][] = waccSteps.map((wacc) =>
    terminalGrowthSteps.map((tg) => {
      const scenario = computeDcfFairValue({
        baseCashFlow: seed.baseCashFlow!,
        netDebt: seed.netDebt,
        sharesOutstanding: seed.sharesOutstanding!,
        growthRatePct,
        waccPct: wacc,
        terminalGrowthPct: tg,
      });
      const fairValuePerShare = scenario?.fairValuePerShare ?? null;
      const upsidePct =
        fairValuePerShare !== null &&
        seed.sharePriceAud !== null &&
        seed.sharePriceAud > 0
          ? ((fairValuePerShare - seed.sharePriceAud) / seed.sharePriceAud) *
            100
          : null;
      return {
        waccPct: wacc,
        terminalGrowthPct: tg,
        fairValuePerShare,
        upsidePct,
        isActive:
          Math.abs(wacc - centerWaccPct) < 0.01 &&
          Math.abs(tg - centerTerminalGrowthPct) < 0.01,
      };
    }),
  );

  return { waccSteps, terminalGrowthSteps, rows };
}

/**
 * Standard 2-stage discounted cash flow model (explicit years + Gordon Growth
 * terminal value). Pure arithmetic — returns null if WACC <= terminal growth.
 */
export function computeDcfFairValue(
  inputs: DcfScenarioInputs,
): DcfScenarioResult | null {
  const years = inputs.years ?? PROJECTION_YEARS;
  const g = inputs.growthRatePct / 100;
  const r = inputs.waccPct / 100;
  const tg = inputs.terminalGrowthPct / 100;

  if (
    !Number.isFinite(inputs.baseCashFlow) ||
    !Number.isFinite(inputs.sharesOutstanding) ||
    inputs.sharesOutstanding <= 0 ||
    r <= tg + 0.0025
  ) {
    return null;
  }

  let pvExplicit = 0;
  let cf = inputs.baseCashFlow;
  for (let year = 1; year <= years; year++) {
    cf = cf * (1 + g);
    pvExplicit += cf / Math.pow(1 + r, year);
  }

  const terminalValue = (cf * (1 + tg)) / (r - tg);
  const pvTerminal = terminalValue / Math.pow(1 + r, years);
  const enterpriseValue = pvExplicit + pvTerminal;
  const equityValue = enterpriseValue - inputs.netDebt;
  const fairValuePerShare = equityValue / inputs.sharesOutstanding;
  const terminalSharePct =
    enterpriseValue > 0 ? (pvTerminal / enterpriseValue) * 100 : 0;

  return {
    enterpriseValue,
    equityValue,
    fairValuePerShare,
    pvExplicitCashFlows: pvExplicit,
    pvTerminalValue: pvTerminal,
    terminalSharePct,
  };
}

/**
 * Bisection solver finding the 10-year cash flow CAGR (%) that equates DCF
 * equity value to the current market capitalisation. Returns null when the
 * implied rate falls outside [-30%, +65%] or base cash flow is non-positive.
 */
export function solveImpliedGrowthRate(params: {
  baseCashFlow: number;
  netDebt: number;
  marketCap: number;
  sharesOutstanding: number;
  waccPct: number;
  terminalGrowthPct: number;
  years?: number;
}): number | null {
  if (
    params.baseCashFlow <= 0 ||
    params.marketCap <= 0 ||
    params.sharesOutstanding <= 0 ||
    params.waccPct <= params.terminalGrowthPct + 0.25
  ) {
    return null;
  }

  const evalDiff = (gPct: number): number | null => {
    const res = computeDcfFairValue({
      baseCashFlow: params.baseCashFlow,
      netDebt: params.netDebt,
      sharesOutstanding: params.sharesOutstanding,
      growthRatePct: gPct,
      waccPct: params.waccPct,
      terminalGrowthPct: params.terminalGrowthPct,
      years: params.years,
    });
    return res ? res.equityValue - params.marketCap : null;
  };

  let lo = -30;
  let hi = 65;
  const fLo = evalDiff(lo);
  const fHi = evalDiff(hi);
  if (fLo === null || fHi === null) return null;
  if (fLo > 0 || fHi < 0) return null;

  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const fMid = evalDiff(mid);
    if (fMid === null) return null;
    if (Math.abs(fMid) / params.marketCap < 1e-4) {
      return Number(mid.toFixed(2));
    }
    if (fMid < 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return Number(((lo + hi) / 2).toFixed(2));
}

function pickBasisFlowPeriod(
  periods: StockFundamentalsPeriod[],
): StockFundamentalsPeriod | null {
  const ttm = periods.find((p) => p.periodType === "ttm");
  const annual = periods.find((p) => p.periodType === "annual");
  if (ttm && annual) {
    return ttm.periodEnd >= annual.periodEnd ? ttm : annual;
  }
  return ttm ?? annual ?? null;
}

function pickBaseCashFlow(
  period: StockFundamentalsPeriod | null,
): { value: number; label: CashFlowMetricLabel } | null {
  if (!period) return null;
  if (period.freeCashFlow !== null && Number.isFinite(period.freeCashFlow)) {
    return { value: period.freeCashFlow, label: "Free cash flow" };
  }
  if (
    period.operatingCashFlow !== null &&
    Number.isFinite(period.operatingCashFlow)
  ) {
    return { value: period.operatingCashFlow, label: "Operating cash flow" };
  }
  if (
    period.operatingIncome !== null &&
    Number.isFinite(period.operatingIncome)
  ) {
    return { value: period.operatingIncome, label: "Operating income (EBIT)" };
  }
  return null;
}

export function extractReverseDcfSeed(params: {
  stockCode: string;
  fundamentals: StockFundamentals | null;
  stock: {
    finalClose?: number;
    marketCap?: number;
    totalProductInIssue?: number;
  };
  rbaCashRatePct?: number | null;
  rbaAsOf?: string | null;
}): ReverseDcfSeed {
  const { stockCode, fundamentals, stock } = params;
  const rbaCashRatePct =
    params.rbaCashRatePct && Number.isFinite(params.rbaCashRatePct)
      ? params.rbaCashRatePct
      : DEFAULT_RBA_CASH_RATE_PCT;
  const defaultWaccPct = Number(
    Math.min(15, Math.max(7, rbaCashRatePct + DEFAULT_EQUITY_RISK_PREMIUM_PCT)).toFixed(2),
  );

  const quality = fundamentals?.quality ?? null;
  const periods = fundamentals?.periods ?? [];
  const flowPeriod = pickBasisFlowPeriod(periods);
  const rawCurrency = flowPeriod?.currency ?? quality?.currency ?? "AUD";
  const currency = (rawCurrency.trim().length > 0 ? rawCurrency : "AUD").toUpperCase();
  const aud = isAud(currency);
  const isFinancial = quality?.isFinancial ?? false;
  const isProperty = quality?.isProperty ?? false;

  const sharePriceAud = lastClose(stock);
  const marketCapAud =
    quality?.marketCap && quality.marketCap > 0
      ? quality.marketCap
      : stock.marketCap && stock.marketCap > 0
        ? stock.marketCap
        : null;

  const latestSharesPeriod = periods.find(
    (p) => p.sharesOutstanding !== null && p.sharesOutstanding > 0,
  );
  const sharesOutstanding =
    latestSharesPeriod?.sharesOutstanding ??
    (stock.totalProductInIssue && stock.totalProductInIssue > 0
      ? stock.totalProductInIssue
      : marketCapAud && sharePriceAud
        ? marketCapAud / sharePriceAud
        : null);

  const latestBalancePeriod = periods.find(
    (p) =>
      p.netDebt !== null ||
      (p.totalDebt !== null && p.cashAndEquivalents !== null),
  );
  const netDebt =
    quality?.netDebt ??
    latestBalancePeriod?.netDebt ??
    (latestBalancePeriod?.totalDebt != null &&
    latestBalancePeriod?.cashAndEquivalents != null
      ? latestBalancePeriod.totalDebt - latestBalancePeriod.cashAndEquivalents
      : 0);

  const pickedFlow = pickBaseCashFlow(flowPeriod);

  let unavailableReason: string | null = null;
  if (isFinancial) {
    unavailableReason =
      "Enterprise-value DCF is withheld for banks and insurers because debt is an operating input rather than capital structure.";
  } else if (!aud) {
    unavailableReason = `${stockCode} reports financial statements in ${currency} while its ASX market cap is in AUD — adjust or use the standalone Reverse-DCF calculator with converted inputs.`;
  } else if (!marketCapAud || !sharesOutstanding) {
    unavailableReason =
      "Market capitalisation or share count is unavailable for this security.";
  } else if (!pickedFlow || pickedFlow.value <= 0) {
    unavailableReason =
      "Trailing free cash flow / operating cash flow is negative or unavailable, so a steady-state DCF cannot solve an implied growth rate (see Cash Runway below).";
  }

  const impliedGrowthPct =
    !unavailableReason && pickedFlow && marketCapAud && sharesOutstanding
      ? solveImpliedGrowthRate({
          baseCashFlow: pickedFlow.value,
          netDebt,
          marketCap: marketCapAud,
          sharesOutstanding,
          waccPct: defaultWaccPct,
          terminalGrowthPct: DEFAULT_TERMINAL_GROWTH_PCT,
        })
      : null;

  return {
    stockCode,
    currency,
    isAudCurrency: aud,
    isFinancial,
    isProperty,
    sharePriceAud,
    marketCapAud,
    sharesOutstanding,
    netDebt,
    baseCashFlow: pickedFlow?.value ?? null,
    baseCashFlowLabel: pickedFlow?.label ?? null,
    baseRevenue: flowPeriod?.revenue ?? null,
    basisPeriodEnd: flowPeriod?.periodEnd ?? null,
    rbaCashRatePct,
    rbaAsOf: params.rbaAsOf ?? null,
    defaultWaccPct,
    defaultTerminalGrowthPct: DEFAULT_TERMINAL_GROWTH_PCT,
    impliedGrowthPct,
    unavailableReason,
  };
}
