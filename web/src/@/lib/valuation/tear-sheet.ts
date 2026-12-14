import { formatAmount } from "~/@/lib/fundamentals/format";
import { industryLabel } from "~/@/lib/industry-placeholder";
import {
  computeDcfFairValue,
  PROJECTION_YEARS,
  type ReverseDcfSeed,
} from "./reverse-dcf";
import type { CashRunwaySummary } from "./cash-runway";

export interface AnalystTearSheetInput {
  stockCode: string;
  companyName: string;
  industry?: string | null;
  lastReportedDate?: string | null;
  percentageShorted?: number | null;
  reportedShortPositions?: number | null;
  daysToCover?: number | null;
  sharePriceAud?: number | null;
  marketCapAud?: number | null;
  dcfSeed?: ReverseDcfSeed | null;
  cashRunway?: CashRunwaySummary | null;
}

function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "n/a";
  return `${v.toFixed(digits)}%`;
}

function fmtSignedPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "n/a";
  return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`;
}

function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) {
    return "n/a";
  }
  return `A$${v.toFixed(2)}`;
}

function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates a self-contained Markdown analyst tear sheet combining ASIC short
 * positioning, Reverse-DCF implied expectations & Bear/Base/Bull valuations,
 * and balance-sheet cash runway / dilution metrics.
 */
export function buildAnalystTearSheetMarkdown(
  input: AnalystTearSheetInput,
): string {
  const code = input.stockCode.toUpperCase();
  const lines: string[] = [
    `# ${input.companyName} (ASX:${code}) — Shorted Analyst Tear Sheet`,
    "",
    `- **Sector / Industry:** ${industryLabel(input.industry) ?? "ASX Listed"}`,
    `- **ASIC Short Position Date:** ${input.lastReportedDate ?? "Latest available (T+4 delay)"}`,
    `- **Short Interest:** ${fmtPct(input.percentageShorted)} (${input.reportedShortPositions && input.reportedShortPositions > 0 ? `${Math.round(input.reportedShortPositions).toLocaleString("en-AU")} shares` : "share count n/a"})`,
    `- **Days to Cover (20d ADV):** ${input.daysToCover && input.daysToCover > 0 ? `${input.daysToCover.toFixed(1)} days` : "n/a"}`,
    `- **Share Price / Market Cap:** ${fmtPrice(input.sharePriceAud)} / ${input.marketCapAud && input.marketCapAud > 0 ? formatAmount(input.marketCapAud, "AUD") : "n/a"}`,
    `- **Source:** https://shorted.com.au/shorts/${code}/financials`,
    "",
  ];

  const dcf = input.dcfSeed;
  if (dcf && !dcf.unavailableReason && dcf.baseCashFlow !== null && dcf.sharesOutstanding !== null) {
    const implied = dcf.impliedGrowthPct;
    const baseG = implied ?? 6;
    const scenarios = [
      {
        label: "Bear",
        g: Math.max(-10, baseG - 6),
        w: Math.min(14, dcf.defaultWaccPct + 1.5),
      },
      { label: "Market-implied", g: baseG, w: dcf.defaultWaccPct },
      {
        label: "Bull",
        g: Math.min(30, baseG + 5),
        w: Math.max(7.5, dcf.defaultWaccPct - 0.75),
      },
    ];

    lines.push(
      `## Reverse-DCF Expectations (${PROJECTION_YEARS}-Year Model)`,
      "",
      `- **Base Cash Flow (${dcf.baseCashFlowLabel ?? "FCF"}):** ${formatAmount(dcf.baseCashFlow, dcf.currency)} (${dcf.basisPeriodEnd ?? "latest period"})`,
      `- **Net Debt:** ${formatAmount(dcf.netDebt, dcf.currency)}`,
      `- **RBA Cash Rate Anchor:** ${dcf.rbaCashRatePct.toFixed(2)}%${dcf.rbaAsOf ? ` (as of ${dcf.rbaAsOf})` : ""}`,
      `- **Default WACC / Terminal Growth:** ${dcf.defaultWaccPct.toFixed(2)}% / ${dcf.defaultTerminalGrowthPct.toFixed(1)}%`,
      `- **Market-Implied ${PROJECTION_YEARS}Y CAGR:** ${fmtSignedPct(implied)}`,
      "",
      "| Scenario | 10Y CAGR | WACC | Fair Value / Share | Implied Gap |",
      "|---|---:|---:|---:|---:|",
    );

    for (const s of scenarios) {
      const r = computeDcfFairValue({
        baseCashFlow: dcf.baseCashFlow,
        netDebt: dcf.netDebt,
        sharesOutstanding: dcf.sharesOutstanding,
        growthRatePct: s.g,
        waccPct: s.w,
        terminalGrowthPct: dcf.defaultTerminalGrowthPct,
      });
      const gap =
        r && dcf.sharePriceAud && dcf.sharePriceAud > 0
          ? ((r.fairValuePerShare - dcf.sharePriceAud) / dcf.sharePriceAud) * 100
          : null;
      lines.push(
        `| ${s.label} | ${fmtSignedPct(s.g)} | ${s.w.toFixed(2)}% | ${fmtPrice(r?.fairValuePerShare)} | ${fmtSignedPct(gap)} |`,
      );
    }
    lines.push("");
  }

  const runway = input.cashRunway;
  if (runway && !runway.isFinancial) {
    lines.push(
      "## Balance Sheet & Cash Runway",
      "",
      `- **Cash & Equivalents:** ${runway.cashAndEquivalents !== null ? formatAmount(runway.cashAndEquivalents, runway.currency) : "n/a"}${runway.cashAsOf ? ` (${runway.cashAsOf})` : ""}`,
      `- **Total Debt / Net Cash:** ${runway.totalDebt !== null ? formatAmount(runway.totalDebt, runway.currency) : "n/a"} / ${runway.netCash !== null ? formatAmount(runway.netCash, runway.currency) : "n/a"}`,
      `- **Cash Runway:** ${runway.runwayMonths !== null ? `${runway.runwayMonths.toFixed(1)} months` : runway.riskTier === "self-funding" ? "Self-funding (positive cash flow)" : "n/a"}`,
      `- **Risk Tier:** ${runway.riskTier}`,
      `- **Share Dilution (1Y):** ${fmtSignedPct(runway.shareDilutionPct1Y)}`,
      "",
    );
  }

  lines.push(
    "---",
    "_Compiled by Shorted.com.au from official ASIC short position reports (T+4 trading-day delay) and company filings. General analytical illustration only — not financial advice._",
  );

  return lines.join("\n");
}

/**
 * Generates a flat 2-column (Metric, Value) CSV tear sheet for spreadsheet import.
 */
export function buildAnalystTearSheetCsv(
  input: AnalystTearSheetInput,
): string {
  const code = input.stockCode.toUpperCase();
  const rows: Array<[string, string | number | null | undefined]> = [
    ["Stock Code", code],
    ["Company Name", input.companyName],
    ["Industry", industryLabel(input.industry) ?? ""],
    ["ASIC Position Date", input.lastReportedDate ?? ""],
    ["Short Interest (%)", input.percentageShorted ?? ""],
    ["Reported Short Shares", input.reportedShortPositions ?? ""],
    ["Days to Cover (20d ADV)", input.daysToCover ?? ""],
    ["Share Price (AUD)", input.sharePriceAud ?? ""],
    ["Market Cap (AUD)", input.marketCapAud ?? ""],
  ];

  const dcf = input.dcfSeed;
  if (dcf && !dcf.unavailableReason) {
    rows.push(
      ["DCF Base Cash Flow Label", dcf.baseCashFlowLabel ?? ""],
      ["DCF Base Cash Flow", dcf.baseCashFlow ?? ""],
      ["DCF Net Debt", dcf.netDebt],
      ["RBA Cash Rate (%)", dcf.rbaCashRatePct],
      ["Default WACC (%)", dcf.defaultWaccPct],
      ["Terminal Growth (%)", dcf.defaultTerminalGrowthPct],
      ["Market-Implied 10Y CAGR (%)", dcf.impliedGrowthPct ?? ""],
    );
  }

  const runway = input.cashRunway;
  if (runway && !runway.isFinancial) {
    rows.push(
      ["Cash & Equivalents", runway.cashAndEquivalents ?? ""],
      ["Total Debt", runway.totalDebt ?? ""],
      ["Net Cash", runway.netCash ?? ""],
      ["Cash Runway (Months)", runway.runwayMonths ?? ""],
      ["Runway Risk Tier", runway.riskTier],
      ["1Y Share Dilution (%)", runway.shareDilutionPct1Y ?? ""],
    );
  }

  return [
    "Metric,Value",
    ...rows.map(([k, v]) => `${csvCell(k)},${csvCell(v)}`),
  ].join("\n");
}
