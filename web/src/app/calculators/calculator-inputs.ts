import {
  DEFAULT_EQUITY_RISK_PREMIUM_PCT,
  DEFAULT_TERMINAL_GROWTH_PCT,
  solveImpliedGrowthRate,
  type ReverseDcfSeed,
} from "~/@/lib/valuation/reverse-dcf";

/** What the calculators read from the address and make of typed figures. Both looks use these. */

export type CalculatorTab = "squeeze" | "dcf" | "portfolio" | "dislocation";

/** `?tab=`, `?code=` and `?h=`, the links the site and shared portfolios use. */
export function readCalculatorParams(
  params: { get(name: string): string | null },
  defaultTab: CalculatorTab,
): { tab: CalculatorTab; code: string; holdings: string | null } {
  const rawTab = params.get("tab");
  const tab =
    rawTab === "dcf"
      ? "dcf"
      : rawTab === "portfolio"
        ? "portfolio"
        : rawTab === "dislocation"
          ? "dislocation"
          : rawTab === "squeeze"
            ? "squeeze"
            : defaultTab;
  return { tab, code: tickerOrAsx(params.get("code") ?? "ASX"), holdings: params.get("h") };
}

export function tickerOrAsx(raw: string): string {
  return raw.trim().toUpperCase().slice(0, 4) || "ASX";
}

/** A reverse-DCF seed from figures typed in millions of Australian dollars and shares. */
export function customReverseDcfSeed({
  stockCode,
  marketCapM,
  netDebtM,
  freeCashFlowM,
  sharesM,
  rbaRatePct,
  rbaAsOf,
}: {
  stockCode: string;
  marketCapM: number;
  netDebtM: number;
  freeCashFlowM: number;
  sharesM: number;
  rbaRatePct: number;
  rbaAsOf: string | null;
}): ReverseDcfSeed {
  const defaultWaccPct = Number(
    Math.min(15, Math.max(7, rbaRatePct + DEFAULT_EQUITY_RISK_PREMIUM_PCT)).toFixed(2),
  );
  const marketCapAud = Math.max(1, marketCapM) * 1e6;
  const netDebt = netDebtM * 1e6;
  const baseCashFlow = freeCashFlowM * 1e6;
  const sharesOutstanding = Math.max(0.1, sharesM) * 1e6;
  const sharePriceAud = marketCapAud / sharesOutstanding;
  const impliedGrowthPct =
    baseCashFlow > 0
      ? solveImpliedGrowthRate({
          baseCashFlow,
          netDebt,
          marketCap: marketCapAud,
          sharesOutstanding,
          waccPct: defaultWaccPct,
          terminalGrowthPct: DEFAULT_TERMINAL_GROWTH_PCT,
        })
      : null;

  return {
    stockCode: stockCode || "ASX",
    currency: "AUD",
    isAudCurrency: true,
    isFinancial: false,
    isProperty: false,
    sharePriceAud,
    marketCapAud,
    sharesOutstanding,
    netDebt,
    baseCashFlow,
    baseCashFlowLabel: "Free cash flow",
    baseRevenue: null,
    basisPeriodEnd: "Custom assumption",
    rbaCashRatePct: rbaRatePct,
    rbaAsOf,
    defaultWaccPct,
    defaultTerminalGrowthPct: DEFAULT_TERMINAL_GROWTH_PCT,
    impliedGrowthPct,
    unavailableReason:
      baseCashFlow <= 0 ? "Enter a positive base free cash flow to solve." : null,
  };
}
