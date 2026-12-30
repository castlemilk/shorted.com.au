"use client";

/**
 * Interactive explorer for /short-flow (ASX T+1 Daily Gross Short Sales).
 *
 * CLIENT-BOUNDARY SAFE: imports only pure data/utility helpers
 * (`industry-placeholder`, `control-classes`, `csv`) and uses inline SVGs so
 * the static ISR route bundle stays tight.
 *
 * FIDELITY: null values for issued capital, T+1 gross short %, or ASIC T+4 net
 * short % always render as "—" (and blank cells in CSV), never as 0.00%.
 */

import Link from "next/link";
import { useId, useMemo, useState } from "react";

import { industryLabel } from "@/lib/industry-placeholder";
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
import type { GrossShortSaleItem } from "~/server/gross-short-sales";
import { GROSS_SHORT_FEED_LIVE } from "@/lib/gross-short-feed";
import { useKept } from "~/@/components/uplift/page/use-kept";

export interface GrossShortFlowExplorerProps {
  rows: readonly GrossShortSaleItem[];
  reportDate: string | null;
}

export type GrossShortFlowSortKey =
  | "gross_short_pct"
  | "gross_short_sales"
  | "asic_net_short_pct"
  | "stock_code";

export const GROSS_SHORT_FLOW_CSV_HEADER =
  "Methodology: ASX T+1 Daily Gross Short Sales measure daily gross short-sale turnover before intraday covering or netting. ASIC T+4 aggregate short interest measures net open short positions four trading days later. Blank cells indicate unreported or unavailable values, never zero.";

const MIN_GROSS_PCT_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 0, label: "All T+1 gross %" },
  { value: 0.25, label: "≥ 0.25% of issued" },
  { value: 0.5, label: "≥ 0.5% of issued" },
  { value: 1, label: "≥ 1.0% of issued" },
];

const SORT_OPTIONS: readonly { value: GrossShortFlowSortKey; label: string }[] = [
  { value: "gross_short_pct", label: "T+1 Gross % of issued" },
  { value: "gross_short_sales", label: "T+1 Gross short shares" },
  { value: "asic_net_short_pct", label: "ASIC T+4 Net short %" },
  { value: "stock_code", label: "Stock code (A–Z)" },
];

const FIELD_LABEL_CLASS =
  "text-[10px] uppercase tracking-wide text-muted-foreground";

const SHARE_NUMBER_FORMATTER = new Intl.NumberFormat("en-AU", {
  maximumFractionDigits: 0,
});

function formatShares(value: number): string {
  return SHARE_NUMBER_FORMATTER.format(value);
}

function formatOptionalPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(2)}%`;
}

function compareNullableDesc(a: number | null, b: number | null): number {
  const aMissing = a === null || !Number.isFinite(a);
  const bMissing = b === null || !Number.isFinite(b);
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  return b - a;
}

export function buildGrossShortFlowCsv(
  rows: readonly GrossShortSaleItem[],
): string {
  return buildCsvDocument(
    GROSS_SHORT_FLOW_CSV_HEADER,
    [
      "Report Date (ASX T+1)",
      "Stock Code",
      "Company Name",
      "Product Class",
      "Industry",
      "T+1 Gross Short Sales (Shares)",
      "Issued Capital (Shares)",
      "T+1 Gross % of Issued",
      "ASIC T+4 Net Short %",
      "ASIC Report Date",
    ],
    rows.map((row) => [
      row.reportDate,
      row.stockCode,
      row.companyName,
      row.productClass,
      industryLabel(row.industry) || "",
      row.grossShortSales,
      row.issuedCapital ?? "",
      row.grossShortPct !== null ? row.grossShortPct.toFixed(2) : "",
      row.asicNetShortPct !== null ? row.asicNetShortPct.toFixed(2) : "",
      row.asicReportDate ?? "",
    ]),
  );
}

function SearchIcon() {
  return (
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

function ChartIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M2.5 12.5h11" />
      <path d="M3.5 10 6.5 6.75 9 8.75 12.5 4" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0 text-primary"
    >
      <path d="M4.25 6.5a3.75 3.75 0 0 1 7.5 0c0 2.75 1 3.75 1.5 4.25H2.75c.5-.5 1.5-1.5 1.5-4.25Z" />
      <path d="M6.75 12.75a1.25 1.25 0 0 0 2.5 0" />
    </svg>
  );
}

export function GrossShortFlowExplorer({
  rows,
  reportDate,
}: GrossShortFlowExplorerProps) {
  const controlsId = useId();
  const [search, setSearch] = useKept("short flow search", "");
  const [industry, setIndustry] = useKept("short flow industry", "");
  const [minGrossPct, setMinGrossPct] = useKept<number>("short flow minGrossPct", 0);
  const [sortBy, setSortBy] = useKept<GrossShortFlowSortKey>("short flow sortBy", "gross_short_pct");
  const [waitlistEmail, setWaitlistEmail] = useState("");
  const [waitlistNote, setWaitlistNote] = useState("");
  const [waitlistCompany, setWaitlistCompany] = useState("");
  const [waitlistState, setWaitlistState] = useState<
    "idle" | "submitting" | "joined" | "error"
  >("idle");
  const [waitlistError, setWaitlistError] = useState<string | null>(null);

  async function handleJoinWaitlist(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedEmail = waitlistEmail.trim();
    if (!trimmedEmail) {
      setWaitlistError("Please enter your email address.");
      setWaitlistState("error");
      return;
    }
    setWaitlistState("submitting");
    setWaitlistError(null);
    try {
      const resp = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          feature: "t1-short-flow",
          note: waitlistNote.trim(),
          company: waitlistCompany,
        }),
      });
      const data = (await resp.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!resp.ok || !data?.ok) {
        setWaitlistError(
          data?.error ?? "Could not join the waitlist right now. Please try again.",
        );
        setWaitlistState("error");
        return;
      }
      setWaitlistState("joined");
    } catch {
      setWaitlistError("Network error while joining the waitlist. Please try again.");
      setWaitlistState("error");
    }
  }

  const industries = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) {
      const label = industryLabel(row.industry);
      if (label) set.add(label);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const normalizedSearch = search.trim().toLowerCase();

  const filteredRows = useMemo(() => {
    const matched = rows.filter((row) => {
      if (minGrossPct > 0) {
        if (row.grossShortPct === null || row.grossShortPct < minGrossPct) {
          return false;
        }
      }
      if (industry && industryLabel(row.industry) !== industry) {
        return false;
      }
      if (normalizedSearch) {
        const codeMatch = row.stockCode.toLowerCase().includes(normalizedSearch);
        const nameMatch = row.companyName.toLowerCase().includes(normalizedSearch);
        if (!codeMatch && !nameMatch) return false;
      }
      return true;
    });

    return matched.sort((a, b) => {
      if (sortBy === "gross_short_sales") {
        if (b.grossShortSales !== a.grossShortSales) {
          return b.grossShortSales - a.grossShortSales;
        }
        return a.stockCode.localeCompare(b.stockCode);
      }
      if (sortBy === "asic_net_short_pct") {
        const cmp = compareNullableDesc(a.asicNetShortPct, b.asicNetShortPct);
        if (cmp !== 0) return cmp;
        const grossCmp = compareNullableDesc(a.grossShortPct, b.grossShortPct);
        if (grossCmp !== 0) return grossCmp;
        return a.stockCode.localeCompare(b.stockCode);
      }
      if (sortBy === "stock_code") {
        return a.stockCode.localeCompare(b.stockCode);
      }
      const pctCmp = compareNullableDesc(a.grossShortPct, b.grossShortPct);
      if (pctCmp !== 0) return pctCmp;
      if (b.grossShortSales !== a.grossShortSales) {
        return b.grossShortSales - a.grossShortSales;
      }
      return a.stockCode.localeCompare(b.stockCode);
    });
  }, [rows, minGrossPct, industry, normalizedSearch, sortBy]);

  const filtersActive = !!normalizedSearch || !!industry || minGrossPct > 0;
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
    const suffix = reportDate ? `-${reportDate}` : "";
    const csv = buildGrossShortFlowCsv(filteredRows);
    triggerCsvDownload(`shorted-asx-t1-gross-short-flow${suffix}.csv`, csv);
  };

  return (
    <div className="space-y-6">
      {rows.length === 0 ? (
        <div
          role="region"
          aria-label="ASX T+1 Daily Gross Short Sales waitlist"
          className="rounded-lg border border-border bg-card p-6 text-sm shadow-xs"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
            Coming Soon · Early Access Waitlist
          </div>
          <h2 className="mt-3 text-base font-semibold tracking-tight text-foreground">
            Join the ASX T+1 Daily Gross Short Sales waitlist
          </h2>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted-foreground">
            Automated access to ASX&rsquo;s daily T+1 gross short-sale feed
            requires a commercial ASX market-data licence. Our pipeline,
            explorer, CSV export, and Pro alert triggers are built — drop your
            email below to get notified first and help us prioritise licensing
            the feed.
          </p>

          {waitlistState === "joined" ? (
            <div
              role="status"
              className="mt-4 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-foreground"
            >
              <p className="font-medium text-emerald-700 dark:text-emerald-400">
                You&rsquo;re on the T+1 Short-Flow waitlist
              </p>
              <p className="mt-1 text-muted-foreground">
                We&rsquo;ve recorded{" "}
                <span className="font-mono text-foreground">{waitlistEmail.trim()}</span>{" "}
                and will email you as soon as licensed ASX T+1 gross short sales
                go live.
              </p>
            </div>
          ) : (
            <form
              onSubmit={handleJoinWaitlist}
              className="mt-4 max-w-xl space-y-2.5"
              noValidate
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <label className="sr-only" htmlFor={`${controlsId}-waitlist-email`}>
                  Email address
                </label>
                <input
                  id={`${controlsId}-waitlist-email`}
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@domain.com"
                  value={waitlistEmail}
                  onChange={(e) => {
                    setWaitlistEmail(e.target.value);
                    if (waitlistState === "error") {
                      setWaitlistState("idle");
                      setWaitlistError(null);
                    }
                  }}
                  disabled={waitlistState === "submitting"}
                  className="h-9 min-w-0 shrink-0 sm:flex-1 sm:shrink rounded-md border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={waitlistState === "submitting"}
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
                >
                  {waitlistState === "submitting" ? "Joining…" : "Join Waitlist →"}
                </button>
              </div>
              <div>
                <label className="sr-only" htmlFor={`${controlsId}-waitlist-note`}>
                  How would you use T+1 short flow? (optional)
                </label>
                <input
                  id={`${controlsId}-waitlist-note`}
                  type="text"
                  maxLength={300}
                  placeholder="Optional: how would you use T+1 short flow? (daily screening, Pro alerts, API)"
                  value={waitlistNote}
                  onChange={(e) => setWaitlistNote(e.target.value)}
                  disabled={waitlistState === "submitting"}
                  className="h-8 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                />
              </div>
              <div className="hidden" aria-hidden="true">
                <label htmlFor={`${controlsId}-waitlist-company`}>Company</label>
                <input
                  id={`${controlsId}-waitlist-company`}
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={waitlistCompany}
                  onChange={(e) => setWaitlistCompany(e.target.value)}
                />
              </div>
              {waitlistError ? (
                <p role="alert" className="text-xs text-destructive">
                  {waitlistError}
                </p>
              ) : null}
            </form>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
            <Link
              href="/shorts"
              prefetch={false}
              className="inline-flex h-8 items-center rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              Browse Live ASIC T+4 Shorts →
            </Link>
            <Link
              href="/squeeze-radar"
              prefetch={false}
              className="inline-flex h-8 items-center rounded-md border border-input bg-background px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              Squeeze Radar
            </Link>
            <Link
              href="/screener"
              prefetch={false}
              className="inline-flex h-8 items-center rounded-md border border-input bg-background px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              Open Short Screener
            </Link>
            <span className="ml-auto text-[11px] text-muted-foreground">
              Or email{" "}
              <a
                href="mailto:support@shorted.com.au?subject=Feature%20request%3A%20ASX%20T%2B1%20Daily%20Gross%20Short%20Sales"
                className="font-mono text-foreground underline decoration-dotted underline-offset-2 hover:text-primary"
              >
                support@shorted.com.au
              </a>
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 items-end gap-2 [&>*]:min-w-0 sm:flex sm:flex-wrap">
            <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
              <label
                htmlFor={`${controlsId}-search`}
                className={FIELD_LABEL_CLASS}
              >
                Search stock or company
              </label>
              <div className="relative">
                <SearchIcon />
                <input
                  id={`${controlsId}-search`}
                  type="search"
                  autoComplete="off"
                  className={`${POLITICS_SEARCH_INPUT_CLASS} sm:w-64`}
                  placeholder="Ticker or company name…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            <label className="flex flex-col gap-1">
              <span className={FIELD_LABEL_CLASS}>Industry</span>
              <select
                id={`${controlsId}-industry`}
                className={POLITICS_SELECT_CLASS}
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              >
                <option value="">All industries</option>
                {industries.map((ind) => (
                  <option key={ind} value={ind}>
                    {ind}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className={FIELD_LABEL_CLASS}>Minimum T+1 gross %</span>
              <select
                id={`${controlsId}-min-gross`}
                className={POLITICS_SELECT_CLASS}
                value={String(minGrossPct)}
                onChange={(e) => setMinGrossPct(Number(e.target.value))}
              >
                {MIN_GROSS_PCT_OPTIONS.map((opt) => (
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
                onChange={(e) =>
                  setSortBy(e.target.value as GrossShortFlowSortKey)
                }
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
                onClick={() => {
                  setSearch("");
                  setIndustry("");
                  setMinGrossPct(0);
                }}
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
                Export CSV
              </button>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground" role="status">
            Showing{" "}
            <span className="tabular-nums font-medium text-foreground">
              {filteredRows.length}
            </span>{" "}
            of <span className="tabular-nums">{rows.length}</span>{" "}
            {rows.length === 1 ? "security" : "securities"}
            {reportDate ? (
              <>
                {" "}
                for ASX trading date{" "}
                <span className="tabular-nums font-medium text-foreground">
                  {reportDate}
                </span>
              </>
            ) : null}
            .
          </p>

          {filteredRows.length === 0 ? (
            <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
              No securities match these filters. Widen the search, industry, or
              minimum T+1 gross short % threshold.
            </p>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  ASX T+1 Daily Gross Short Sales compared alongside latest ASIC
                  T+4 aggregate net short interest.
                </caption>
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3">
                      Stock &amp; Company
                    </th>
                    <th scope="col" className="hidden py-2 pr-3 md:table-cell">
                      Industry
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right">
                      T+1 Gross Short Sales (shares)
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right">
                      T+1 Gross % of Issued
                    </th>
                    <th scope="col" className="py-2 text-right">
                      ASIC T+4 Net Short %
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const displayIndustry = industryLabel(row.industry);
                    const rowKey = `${row.stockCode}-${row.productClass}`;
                    const showProductBadge =
                      row.productClass &&
                      row.productClass.toUpperCase() !== "ORDINARY";

                    return (
                      <tr
                        key={rowKey}
                        className="border-b transition-colors hover:bg-muted/40"
                      >
                        <th
                          scope="row"
                          className="py-2.5 pr-3 text-left font-normal"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <Link
                                href={`/shorts/${encodeURIComponent(row.stockCode)}`}
                                prefetch={false}
                                className="font-medium text-foreground hover:underline"
                              >
                                {row.stockCode}
                              </Link>
                              <Link
                                href={`/chart/${encodeURIComponent(row.stockCode)}`}
                                prefetch={false}
                                aria-label={`Open ${row.stockCode} chart`}
                                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground"
                              >
                                <ChartIcon />
                                <span>Chart</span>
                              </Link>
                              {showProductBadge ? (
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                                  {row.productClass}
                                </span>
                              ) : null}
                            </div>
                            {row.companyName ? (
                              <span className="block truncate text-[11px] text-muted-foreground">
                                {row.companyName}
                              </span>
                            ) : null}
                            {displayIndustry ? (
                              <span className="block text-[10px] text-muted-foreground md:hidden">
                                {displayIndustry}
                              </span>
                            ) : null}
                          </div>
                        </th>
                        <td className="hidden py-2.5 pr-3 text-xs text-muted-foreground md:table-cell">
                          {displayIndustry || "—"}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">
                          {formatShares(row.grossShortSales)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums font-medium text-foreground">
                          {formatOptionalPercent(row.grossShortPct)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums text-muted-foreground">
                          <span>{formatOptionalPercent(row.asicNetShortPct)}</span>
                          {row.asicNetShortPct !== null && row.asicReportDate ? (
                            <span className="block text-[10px] text-muted-foreground/80">
                              as at {row.asicReportDate}
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <RadarRowGate
        tier={gate.tier}
        totalRows={filteredRows.length}
        visibleRows={visibleRows.length}
        surfacePath="/short-flow"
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

      <section
        aria-label="Pro alerts and weekly portfolio short-risk digest"
        className="flex flex-col gap-3 rounded-lg border border-border/80 bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5">
            <BellIcon />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-foreground">
              Track short-flow spikes across your own ASX holdings
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Build a watchlist for the Weekly Portfolio Short-Exposure Digest or
              upgrade for Pro threshold alerts when short activity moves on your
              stocks.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            href="/portfolio"
            prefetch={false}
            className="inline-flex h-11 items-center justify-center rounded-md border border-input bg-background px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted sm:h-9"
          >
            Weekly Portfolio Digest →
          </Link>
          <Link
            href={
              GROSS_SHORT_FEED_LIVE
                ? "/alerts?condition=gross-short-spike&threshold=1"
                : "/alerts?condition=short-interest-rises&threshold=1"
            }
            prefetch={false}
            className="inline-flex h-11 items-center justify-center rounded-md border border-primary/40 bg-primary/10 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-primary/20 sm:h-9"
          >
            {GROSS_SHORT_FEED_LIVE ? "Set T+1 Short Alert" : "Set Short Interest Alert"} →
          </Link>
        </div>
      </section>
    </div>
  );
}
