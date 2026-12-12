import {
  latestResultPeriod,
  latestResultSourceDocument,
  valueSource,
} from "~/@/components/stocks/fundamentals-model";
import { basisDescription, periodColumnLabel } from "~/@/lib/fundamentals/format";
import type { StockFundamentals } from "~/app/actions/getStockFundamentals";
import { STOCK_TAB_TITLE_MAX } from "./stock-tab-title";

// Stable per URL, including for crawlers. Leave unset outside an approved pilot.
export function financialResultsEnabled(code: string): boolean {
  return (
    !!code &&
    (process.env.SHORTED_FINANCIALS_PILOT_CODES ?? "")
      .split(",")
      .some((item) => item.trim().toUpperCase() === code)
  );
}

/** Use only the period and filing shown by LatestResult. Never search back
 * through the series to manufacture a more attractive headline. */
export function financialResultsCopy(
  company: string,
  code: string,
  data: StockFundamentals | null,
) {
  if (!company || company === code || data?.stockCode !== code) return null;
  const row = latestResultPeriod(data.periods);
  if (!row || !latestResultSourceDocument(data)) return null;
  const { periodType, periodEnd, fiscalYear, currency, netIncome, revenue } = row;
  if (periodType !== "annual" && periodType !== "half") return null;
  const end = new Date(periodEnd);
  if (
    !Number.isFinite(end.getTime()) ||
    end.toISOString().slice(0, 10) !== periodEnd ||
    !fiscalYear ||
    !Number.isInteger(fiscalYear) ||
    !/^[A-Z]{3}$/.test(currency) ||
    Math.abs(fiscalYear - end.getUTCFullYear()) > 1
  )
    return null;
  if (
    data.periods.some(
      (other) => other !== row && other.periodType === periodType && other.periodEnd === periodEnd,
    )
  )
    return null;

  const measures: string[] = [];
  if (Number.isFinite(revenue) && valueSource(row, "revenue") === "asx-filing-extraction") {
    measures.push("revenue");
  }
  if (
    netIncome !== null &&
    Number.isFinite(netIncome) &&
    valueSource(row, "net_income") === "asx-filing-extraction"
  ) {
    measures.push(netIncome < 0 ? "loss" : netIncome > 0 ? "profit" : "net income");
  }
  if (!measures.length) return null;
  const label = periodColumnLabel(periodType, periodEnd, fiscalYear);
  const lead = `${company} (${code}) ${label} results`;
  if (lead.length > STOCK_TAB_TITLE_MAX) return null;
  const metrics = measures.join(" and ");
  const full = `${lead} – ${metrics}`;
  return {
    title: full.length <= STOCK_TAB_TITLE_MAX ? full : lead,
    description: `${lead}. ${basisDescription(periodType, periodEnd)}. See ${metrics} in ${currency} and the source filing.`,
  };
}
