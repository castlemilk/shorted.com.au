import type { StockFundamentals, StockFundamentalsPeriod } from "~/app/actions/getStockFundamentals";
import { statementYears } from "~/@/lib/uplift/statement-flow";

const LINES = ["revenue", "grossProfit", "operatingIncome", "ebit", "pretaxIncome", "taxProvision", "netIncome"] as const;
/** One annual period, in millions. */
export const annual = (fiscalYear: number, millions: Partial<Record<(typeof LINES)[number], number>>, currency = "AUD") =>
  ({
    periodType: "annual",
    periodEnd: `${fiscalYear}-06-30`,
    fiscalYear,
    currency,
    ...Object.fromEntries(LINES.map((line) => [line, line in millions ? millions[line]! * 1e6 : null])),
  }) as StockFundamentalsPeriod;
export const fundamentalsOf = (periods: StockFundamentalsPeriod[], isFinancial = false) =>
  ({ stockCode: "PLS", periods, quality: { isFinancial } }) as unknown as StockFundamentals;

/** PLS's accounts as its public Financials page had them on 2 January 2027. */
export const PLS_FY26 = annual(2026, { revenue: 1930, grossProfit: 880.7, operatingIncome: 445.9, ebit: 878.8, pretaxIncome: 793.5, taxProvision: 267.7, netIncome: 525.8 });
export const PLS_FY25 = annual(2025, { revenue: 768.9, grossProfit: 331.6, operatingIncome: -22.4, ebit: -146, pretaxIncome: -221.1, taxProvision: -25.3, netIncome: -195.8 });
export const upliftStatementYears = statementYears(fundamentalsOf([PLS_FY26, PLS_FY25]));
