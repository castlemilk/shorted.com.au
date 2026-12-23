"use client";

/**
 * Interactive explorer for /cash-runway.
 *
 * CLIENT-BOUNDARY SAFE: imports only pure utility modules (`industry-placeholder`,
 * `control-classes`, `csv`) and uses lightweight inline SVGs to keep the static
 * ISR route bundle tight (zero lucide-react or charting dependencies).
 *
 * DATA INTEGRITY: missing figures stay "—" (never coerced to 0), N/A quarters
 * for cash-flow positive filers display "Cash-flow +", and every printed
 * industry passes through `industryLabel()` so ASX placeholders ("Not Applic",
 * "Class Pend") never reach a reader.
 */

import Link from "next/link";
import { useId, useMemo, useState } from "react";

import { industryLabel } from "@/lib/industry-placeholder";
import { safeExternalHref } from "@/lib/safe-external-href";
import {
  POLITICS_FILTER_BUTTON_CLASS,
  POLITICS_PAGER_BUTTON_CLASS,
  POLITICS_SEARCH_INPUT_CLASS,
  POLITICS_SELECT_CLASS,
} from "@/lib/politics/control-classes";
import { buildCsvDocument, triggerCsvDownload } from "@/lib/politics/csv";
import { FunnelGatePromptLazy } from "~/@/components/funnel/funnel-gate-prompt-lazy";
import { RadarRowGate, visibleRadarRowLimit } from "~/@/components/funnel/radar-row-gate";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import type { GateStage } from "~/@/lib/funnel/usage-meter";
import type {
  AppendixCashRunwayRow,
  AppendixFormType,
} from "~/server/cash-runway";

export type { AppendixCashRunwayRow, AppendixFormType };

export type RunwayFilterKey = "all" | "under_2" | "under_4" | "cf_positive";
export type FormFilterKey = "all" | AppendixFormType;
export type CashRunwaySortKey =
  | "quarters_asc"
  | "short_pct_desc"
  | "funding_asc"
  | "announcement_desc";

export interface CashRunwayExplorerProps {
  rows: readonly AppendixCashRunwayRow[];
}

export const CASH_RUNWAY_CSV_SOURCE =
  "ASX Appendix 4C / 5B Quarterly Cash Flow Reports & ASIC Short Positions";

const FORM_OPTIONS: { value: FormFilterKey; label: string }[] = [
  { value: "all", label: "All forms (4C & 5B)" },
  { value: "appendix_4c", label: "Appendix 4C (Tech / Industrial)" },
  { value: "appendix_5b", label: "Appendix 5B (Mining / Resources)" },
];

const RUNWAY_OPTIONS: { value: RunwayFilterKey; label: string }[] = [
  { value: "all", label: "All runway tiers" },
  { value: "under_2", label: "< 2 quarters" },
  { value: "under_4", label: "< 4 quarters" },
  { value: "cf_positive", label: "Cash-flow positive" },
];

const MIN_SHORT_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "All short levels" },
  { value: 2, label: "≥ 2% short interest" },
  { value: 5, label: "≥ 5% short interest" },
];

const SORT_OPTIONS: { value: CashRunwaySortKey; label: string }[] = [
  { value: "quarters_asc", label: "Shortest runway first" },
  { value: "short_pct_desc", label: "Highest short interest %" },
  { value: "funding_asc", label: "Lowest available funding" },
  { value: "announcement_desc", label: "Newest filing date" },
];

const FIELD_LABEL_CLASS =
  "text-[10px] uppercase tracking-wide text-muted-foreground";

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatIsoDateShort(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate || "—";
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const month = MONTHS_SHORT[monthIdx];
  if (!month || Number.isNaN(day)) return isoDate;
  return `${day} ${month} ${year}`;
}

function currencyPrefix(currency: string): string {
  switch (currency.toUpperCase()) {
    case "USD":
      return "US$";
    case "NZD":
      return "NZ$";
    case "GBP":
      return "£";
    case "EUR":
      return "€";
    case "CAD":
      return "C$";
    default:
      return "A$";
  }
}

export function formatCompactMoney(
  amount: number | null,
  currency: string,
  signed = false,
): string {
  if (amount === null || !Number.isFinite(amount)) return "—";
  const sign = amount < 0 ? "-" : signed && amount > 0 ? "+" : "";
  const abs = Math.abs(amount);
  const prefix = currencyPrefix(currency || "AUD");
  if (abs >= 1_000_000_000) {
    return `${sign}${prefix}${(abs / 1_000_000_000).toFixed(2)}b`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${prefix}${(abs / 1_000_000).toFixed(1)}m`;
  }
  if (abs >= 1_000) {
    return `${sign}${prefix}${Math.round(abs / 1_000).toLocaleString("en-AU")}k`;
  }
  return `${sign}${prefix}${Math.round(abs).toLocaleString("en-AU")}`;
}

export function isSafeExternalUrl(raw: string): boolean {
  return Boolean(safeExternalHref(raw));
}

function formShortLabel(formType: AppendixFormType): string {
  return formType === "appendix_5b" ? "Appendix 5B" : "Appendix 4C";
}

function quartersSortRank(row: AppendixCashRunwayRow): number {
  if (row.estimatedQuartersFunding !== null && Number.isFinite(row.estimatedQuartersFunding)) {
    return row.estimatedQuartersFunding;
  }
  if (row.isCashFlowPositive === true) {
    return 1e9;
  }
  return 1e12;
}

export function buildCashRunwayCsv(
  rows: readonly AppendixCashRunwayRow[],
): string {
  return buildCsvDocument(
    CASH_RUNWAY_CSV_SOURCE,
    [
      "Stock Code",
      "Company Name",
      "Industry",
      "Form Type",
      "Quarter End Date",
      "Announcement Date",
      "Est. Quarters Funding",
      "Cash-Flow Positive",
      "Currency",
      "Total Available Funding",
      "Quarterly Operating Cash Flow",
      "Cash & Equivalents",
      "Unused Financing",
      "ASIC Short Interest (%)",
      "Source Filing URL",
    ],
    rows.map((row) => [
      row.stockCode,
      row.companyName,
      industryLabel(row.industry) || "",
      formShortLabel(row.formType),
      row.quarterEndDate,
      row.announcementDate,
      row.estimatedQuartersFunding !== null
        ? row.estimatedQuartersFunding.toFixed(1)
        : row.isCashFlowPositive === true
          ? "N/A (Cash-flow positive)"
          : "",
      row.isCashFlowPositive === null
        ? ""
        : row.isCashFlowPositive
          ? "Yes"
          : "No",
      row.currency || "AUD",
      row.totalAvailableFundingAud !== null
        ? Math.round(row.totalAvailableFundingAud)
        : "",
      row.netOperatingCashFlowAud !== null
        ? Math.round(row.netOperatingCashFlowAud)
        : "",
      row.cashAndEquivalentsAud !== null
        ? Math.round(row.cashAndEquivalentsAud)
        : "",
      row.unusedFinancingAud !== null ? Math.round(row.unusedFinancingAud) : "",
      row.shortPercent !== null ? row.shortPercent.toFixed(2) : "",
      row.sourceUrl,
    ]),
  );
}

function DownloadIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="13"
      height="13"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M8 2.5v7.5m0 0L5.25 7.25M8 10l2.75-2.75M3 12.5h10" />
    </svg>
  );
}

function ExternalArrowIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M6 3.5h6.5V10M12.25 3.75 4.5 11.5" />
    </svg>
  );
}

function RunwayBadge({ row }: { row: AppendixCashRunwayRow }) {
  if (row.isCashFlowPositive === true && row.estimatedQuartersFunding === null) {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain">
        Cash-flow +
      </span>
    );
  }
  if (row.estimatedQuartersFunding === null) {
    return (
      <span className="text-muted-foreground" aria-label="Not stated">
        —
      </span>
    );
  }
  const q = row.estimatedQuartersFunding;
  if (q < 2) {
    return (
      <span className="inline-flex items-center rounded-full border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-rose-700 dark:text-rose-300 uplift:border-loss/30 uplift:bg-loss/10 uplift:text-loss">
        {q.toFixed(1)}Q
      </span>
    );
  }
  if (q < 4) {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-amber-700 dark:text-amber-300 uplift:border-warn/30 uplift:bg-warn/10 uplift:text-warn">
        {q.toFixed(1)}Q
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium tabular-nums text-foreground">
      {q.toFixed(1)}Q
    </span>
  );
}

export function CashRunwayExplorer({ rows }: CashRunwayExplorerProps) {
  const controlsId = useId();
  const [search, setSearch] = useState("");
  const [formFilter, setFormFilter] = useState<FormFilterKey>("all");
  const [runwayFilter, setRunwayFilter] = useState<RunwayFilterKey>("all");
  const [minShort, setMinShort] = useState<number>(0);
  const [sortBy, setSortBy] = useState<CashRunwaySortKey>("quarters_asc");

  const summary = useMemo(() => {
    let under2 = 0;
    let twoTo4 = 0;
    let cfPositive = 0;
    for (const row of rows) {
      if (row.isCashFlowPositive === true && row.estimatedQuartersFunding === null) {
        cfPositive += 1;
      } else if (row.estimatedQuartersFunding !== null) {
        if (row.estimatedQuartersFunding < 2) {
          under2 += 1;
        } else if (row.estimatedQuartersFunding < 4) {
          twoTo4 += 1;
        }
      }
    }
    return { total: rows.length, under2, twoTo4, cfPositive };
  }, [rows]);

  const normalizedSearch = search.trim().toLowerCase();

  const filteredRows = useMemo(() => {
    const matched = rows.filter((row) => {
      if (formFilter !== "all" && row.formType !== formFilter) {
        return false;
      }
      if (runwayFilter === "under_2") {
        if (
          row.estimatedQuartersFunding === null ||
          row.estimatedQuartersFunding >= 2
        ) {
          return false;
        }
      } else if (runwayFilter === "under_4") {
        if (
          row.estimatedQuartersFunding === null ||
          row.estimatedQuartersFunding >= 4
        ) {
          return false;
        }
      } else if (runwayFilter === "cf_positive") {
        if (row.isCashFlowPositive !== true) {
          return false;
        }
      }
      if (minShort > 0) {
        if (row.shortPercent === null || row.shortPercent < minShort) {
          return false;
        }
      }
      if (normalizedSearch) {
        const codeMatch = row.stockCode.toLowerCase().includes(normalizedSearch);
        const nameMatch = row.companyName.toLowerCase().includes(normalizedSearch);
        if (!codeMatch && !nameMatch) return false;
      }
      return true;
    });

    return matched.sort((a, b) => {
      if (sortBy === "short_pct_desc") {
        const sa = a.shortPercent ?? -1;
        const sb = b.shortPercent ?? -1;
        if (sb !== sa) return sb - sa;
        return quartersSortRank(a) - quartersSortRank(b);
      }
      if (sortBy === "funding_asc") {
        const fa = a.totalAvailableFundingAud ?? Number.POSITIVE_INFINITY;
        const fb = b.totalAvailableFundingAud ?? Number.POSITIVE_INFINITY;
        if (fa !== fb) return fa - fb;
        return a.stockCode.localeCompare(b.stockCode);
      }
      if (sortBy === "announcement_desc") {
        const cmp = b.announcementDate.localeCompare(a.announcementDate);
        if (cmp !== 0) return cmp;
        return a.stockCode.localeCompare(b.stockCode);
      }
      // Default: quarters_asc (shortest numeric runway first, then cash-flow +, then missing)
      const qa = quartersSortRank(a);
      const qb = quartersSortRank(b);
      if (qa !== qb) return qa - qb;
      const sa = a.shortPercent ?? -1;
      const sb = b.shortPercent ?? -1;
      if (sb !== sa) return sb - sa;
      return a.stockCode.localeCompare(b.stockCode);
    });
  }, [rows, formFilter, runwayFilter, minShort, normalizedSearch, sortBy]);

  const filtersActive =
    Boolean(normalizedSearch) ||
    formFilter !== "all" ||
    runwayFilter !== "all" ||
    minShort > 0;

  const resetFilters = () => {
    setSearch("");
    setFormFilter("all");
    setRunwayFilter("all");
    setMinShort(0);
  };

  const gate = useFeatureGate("radar_export");
  const [manualGate, setManualGate] = useState<Exclude<GateStage, "none"> | null>(null);
  const activeGate = gate.blockedGate ?? manualGate;
  const rowLimit = visibleRadarRowLimit(gate.tier);
  const visibleRows = useMemo(
    () => (Number.isFinite(rowLimit) ? filteredRows.slice(0, rowLimit) : filteredRows),
    [filteredRows, rowLimit],
  );

  const handleDownloadCsv = () => {
    if (!gate.attemptUse()) return;
    const csv = buildCashRunwayCsv(filteredRows);
    triggerCsvDownload("shorted-asx-cash-runway.csv", csv);
  };

  if (rows.length === 0) {
    return (
      <div className="space-y-6">
        <div
          role="status"
          className="rounded-lg border border-dashed border-border bg-muted/20 p-6 text-center"
        >
          <p className="text-sm font-medium text-foreground">
            First Appendix 4C &amp; 5B extraction is pending
          </p>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-muted-foreground">
            Quarterly cash flow filings from ASX Listing Rule 4.7B (Appendix 4C) and Listing
            Rule 5.3 (Appendix 5B) will appear here once the initial extraction pass finishes.
            Missing values are never estimated or coerced to zero.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <Link
              href="/screener"
              prefetch={false}
              className="inline-flex h-9 items-center rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
            >
              Open ASX Short Screener →
            </Link>
            <Link
              href="/shorts"
              prefetch={false}
              className="inline-flex h-9 items-center rounded-md border border-input bg-background px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Browse Top Shorted Stocks
            </Link>
          </div>
        </div>

        <CtaStrip />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg border border-border/80 bg-card p-3">
          <p className={FIELD_LABEL_CLASS}>Tracked Filings</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
            {summary.total}
          </p>
        </div>
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 uplift:border-loss/30 uplift:bg-loss/5">
          <p className={FIELD_LABEL_CLASS}>&lt; 2 Quarters</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-rose-700 dark:text-rose-300 uplift:text-loss">
            {summary.under2}
          </p>
        </div>
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 uplift:border-warn/30 uplift:bg-warn/5">
          <p className={FIELD_LABEL_CLASS}>2–4 Quarters</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-300 uplift:text-warn">
            {summary.twoTo4}
          </p>
        </div>
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 uplift:border-gain/30 uplift:bg-gain/5">
          <p className={FIELD_LABEL_CLASS}>Cash-Flow +</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300 uplift:text-gain">
            {summary.cfPositive}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 items-end gap-2 [&>*]:min-w-0 sm:flex sm:flex-wrap">
        <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
          <label htmlFor={`${controlsId}-search`} className={FIELD_LABEL_CLASS}>
            Search stock or company
          </label>
          <div className="relative">
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 opacity-70"
            >
              <circle cx="7" cy="7" r="4.5" />
              <path d="M10.5 10.5L14 14" strokeLinecap="round" />
            </svg>
            <input
              id={`${controlsId}-search`}
              type="search"
              autoComplete="off"
              className={`${POLITICS_SEARCH_INPUT_CLASS} sm:w-56`}
              placeholder="ASX code or company…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL_CLASS}>Form</span>
          <select
            id={`${controlsId}-form`}
            className={POLITICS_SELECT_CLASS}
            value={formFilter}
            onChange={(e) => setFormFilter(e.target.value as FormFilterKey)}
          >
            {FORM_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL_CLASS}>Runway</span>
          <select
            id={`${controlsId}-runway`}
            className={POLITICS_SELECT_CLASS}
            value={runwayFilter}
            onChange={(e) => setRunwayFilter(e.target.value as RunwayFilterKey)}
          >
            {RUNWAY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL_CLASS}>Min short %</span>
          <select
            id={`${controlsId}-min-short`}
            className={POLITICS_SELECT_CLASS}
            value={String(minShort)}
            onChange={(e) => setMinShort(Number(e.target.value))}
          >
            {MIN_SHORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL_CLASS}>Sort by</span>
          <select
            id={`${controlsId}-sort`}
            className={POLITICS_SELECT_CLASS}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as CashRunwaySortKey)}
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        {filtersActive ? (
          <button
            type="button"
            onClick={resetFilters}
            className={POLITICS_FILTER_BUTTON_CLASS}
          >
            Clear filters
          </button>
        ) : null}

        <div className="col-span-2 flex items-end sm:col-span-1 sm:ml-auto">
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={filteredRows.length === 0}
            className={`${POLITICS_PAGER_BUTTON_CLASS} inline-flex w-full items-center justify-center gap-1.5 text-xs sm:w-auto`}
          >
            <DownloadIcon />
            Download CSV
          </button>
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground" role="status">
        Showing{" "}
        <span className="tabular-nums font-medium text-foreground">
          {filteredRows.length}
        </span>{" "}
        of <span className="tabular-nums">{rows.length}</span>{" "}
        {rows.length === 1 ? "ASX quarterly filing" : "ASX quarterly filings"}.
      </p>

      {filteredRows.length === 0 ? (
        <div className="rounded-md border border-dashed p-5 text-center text-sm text-muted-foreground">
          <p>No filings match the current filters.</p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-2 text-xs font-medium text-foreground underline underline-offset-2"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border/80">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Latest ASX Appendix 4C and Appendix 5B quarterly cash runway reports
              juxtaposed with ASIC T+4 aggregate short interest.
            </caption>
            <thead>
              <tr className="border-b bg-muted/30 text-left text-[11px] text-muted-foreground">
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Stock &amp; Company
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Form &amp; Quarter
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Est. Quarters Left
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Available Funding
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Qtr Operating Cash Flow
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  ASIC Short %
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Filing
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const cleanIndustry = industryLabel(row.industry);
                const ocfPositive =
                  row.netOperatingCashFlowAud !== null &&
                  row.netOperatingCashFlowAud > 0;
                const ocfNegative =
                  row.netOperatingCashFlowAud !== null &&
                  row.netOperatingCashFlowAud < 0;

                return (
                  <tr
                    key={`${row.stockCode}-${row.formType}-${row.quarterEndDate}`}
                    className="border-b last:border-b-0 transition-colors hover:bg-muted/30"
                  >
                    <th
                      scope="row"
                      className="px-3 py-2.5 text-left font-normal"
                    >
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2">
                          <Link
                            href={`/shorts/${row.stockCode}`}
                            prefetch={false}
                            className="font-mono font-semibold text-foreground hover:underline"
                          >
                            {row.stockCode}
                          </Link>
                          {cleanIndustry ? (
                            <span className="truncate text-[10px] text-muted-foreground">
                              {cleanIndustry}
                            </span>
                          ) : null}
                        </div>
                        <span className="block max-w-[240px] truncate text-xs text-muted-foreground">
                          {row.companyName}
                        </span>
                      </div>
                    </th>

                    <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                      <span
                        className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                          row.formType === "appendix_5b"
                            ? "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 uplift:border-chart-2/30 uplift:bg-chart-2/10 uplift:text-chart-2 uplift-dark:text-chart-2"
                            : "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300 uplift:border-chart-3/30 uplift:bg-chart-3/10 uplift:text-chart-3 uplift-dark:text-chart-3"
                        }`}
                      >
                        {formShortLabel(row.formType)}
                      </span>
                      <div className="mt-0.5 text-[11px] tabular-nums text-foreground">
                        QE {formatIsoDateShort(row.quarterEndDate)}
                      </div>
                      <div className="text-[10px] tabular-nums text-muted-foreground">
                        Filed {formatIsoDateShort(row.announcementDate)}
                      </div>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <RunwayBadge row={row} />
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-foreground">
                      {formatCompactMoney(
                        row.totalAvailableFundingAud,
                        row.currency,
                      )}
                    </td>

                    <td
                      className={`whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums ${
                        ocfNegative
                          ? "text-rose-700 dark:text-rose-300 uplift:text-loss uplift-dark:text-loss"
                          : ocfPositive
                            ? "text-emerald-700 dark:text-emerald-300 uplift:text-gain uplift-dark:text-gain"
                            : "text-muted-foreground"
                      }`}
                    >
                      {formatCompactMoney(
                        row.netOperatingCashFlowAud,
                        row.currency,
                        true,
                      )}
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                      {row.shortPercent !== null ? (
                        <Link
                          href={`/shorts/${row.stockCode}`}
                          prefetch={false}
                          className="font-medium text-foreground hover:underline"
                        >
                          {row.shortPercent.toFixed(2)}%
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 text-right text-xs">
                      <div className="inline-flex items-center justify-end gap-2">
                        {(() => {
                          const pdfHref = safeExternalHref(row.sourceUrl);
                          return pdfHref ? (
                            <a
                              href={pdfHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open ASX ${formShortLabel(row.formType)} PDF for ${row.stockCode}`}
                              className="inline-flex items-center gap-1 rounded border border-border/80 px-2 py-1 text-[11px] text-muted-foreground hover:border-foreground/40 hover:text-foreground"
                            >
                              <span>PDF</span>
                              <ExternalArrowIcon />
                            </a>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          );
                        })()}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <RadarRowGate
        tier={gate.tier}
        totalRows={filteredRows.length}
        visibleRows={visibleRows.length}
        surfacePath="/cash-runway"
        onOpenGate={(stage) => setManualGate(stage)}
      />

      {activeGate && (
        <FunnelGatePromptLazy
          feature="radar_export"
          gate={activeGate}
          used={gate.usage.used}
          limit={gate.usage.limit}
          onDismiss={() => {
            gate.dismissGate();
            setManualGate(null);
          }}
        />
      )}

      <CtaStrip />
    </div>
  );
}

function CtaStrip() {
  return (
    <section
      aria-label="Screener and weekly portfolio brief"
      className="flex flex-col gap-3 rounded-lg border border-border/80 bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-1">
        <p className="text-xs font-medium text-foreground">
          Screen dilution risk alongside short-interest momentum
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Combine ASX short positions, liquidity, and valuation ratios in the Pro Screener,
          or track weekly short-exposure shifts across your own holdings.
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Link
          href="/alerts?condition=cash-runway-below&threshold=2"
          prefetch={false}
          className="inline-flex h-11 items-center justify-center rounded-md border border-primary/40 bg-primary/10 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-primary/20 sm:h-9"
        >
          Set Runway Alert →
        </Link>
        <Link
          href="/screener"
          prefetch={false}
          className="inline-flex h-11 items-center justify-center rounded-md border border-input bg-background px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted sm:h-9"
        >
          Pro Screener →
        </Link>
        <Link
          href="/portfolio"
          prefetch={false}
          className="inline-flex h-11 items-center justify-center rounded-md border border-input bg-background px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-9"
        >
          Weekly Digest →
        </Link>
      </div>
    </section>
  );
}
