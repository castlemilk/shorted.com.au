"use client";

/**
 * Interactive explorer for /politicians/short-interest.
 *
 * CLIENT-BOUNDARY SAFE: imports only pure data/utility modules (`party-palette`,
 * `control-classes`, `csv`) and uses lightweight inline SVGs/badges to keep the
 * static ISR route bundle tight. Never imports `compliance.tsx` or `~/gen/…` —
 * the static host page owns `<ShortInterestCaveat>`, `<SourceLine>`, and
 * `<CaveatNote>`.
 *
 * EDITORIAL: every figure juxtaposes two separate public facts — ASIC
 * company-wide short interest and APH Registers of Interests declarations.
 * Registers disclose what is declared, never quantity, holding size, or value.
 */

import Link from "next/link";
import { Fragment, useId, useMemo, useState } from "react";

import { industryLabel } from "@/lib/industry-placeholder";
import { partyLabel } from "@/lib/politics/party-palette";
import {
  POLITICS_FILTER_BUTTON_CLASS,
  POLITICS_PAGER_BUTTON_CLASS,
  POLITICS_SEARCH_INPUT_CLASS,
  POLITICS_SELECT_CLASS,
} from "@/lib/politics/control-classes";
import { buildCsvDocument, triggerCsvDownload } from "@/lib/politics/csv";

export interface ShortInterestOverlapMember {
  slug: string;
  displayName: string;
  partyAb: string;
  chamber?: string;
  stateCode?: string;
}

export interface ShortInterestOverlapPartyCount {
  partyAb: string;
  party: string;
  politicianCount: number;
}

export interface ShortInterestOverlapRow {
  stockCode: string;
  companyName: string;
  industry: string;
  shortPercent: number;
  politicianCount: number;
  partyCounts: ShortInterestOverlapPartyCount[];
  members: ShortInterestOverlapMember[];
}

export interface ShortInterestOverlapExplorerProps {
  rows: readonly ShortInterestOverlapRow[];
}

export type OverlapSortKey = "short_percent" | "member_count" | "stock_code";

export const SHORT_INTEREST_CSV_CAVEAT =
  "Two separate public facts: ASIC short interest is company-wide; APH Registers disclose what is declared, not quantity or value";

const MIN_SHORT_OPTIONS: { value: number; label: string }[] = [
  { value: 2, label: "≥ 2% short interest" },
  { value: 5, label: "≥ 5% short interest" },
  { value: 10, label: "≥ 10% short interest" },
];

const SORT_OPTIONS: { value: OverlapSortKey; label: string }[] = [
  { value: "short_percent", label: "Company short interest %" },
  { value: "member_count", label: "Members declaring" },
  { value: "stock_code", label: "Stock code (A–Z)" },
];

const FIELD_LABEL_CLASS = "text-[10px] uppercase tracking-wide text-muted-foreground";

export function buildShortInterestOverlapCsv(
  rows: readonly ShortInterestOverlapRow[],
): string {
  return buildCsvDocument(
    SHORT_INTEREST_CSV_CAVEAT,
    [
      "Stock Code",
      "Company Name",
      "Industry",
      "Company Short Interest (%)",
      "Members Declaring",
      "Declaring Members",
      "Disclosure Caveat",
    ],
    rows.map((row) => [
      row.stockCode,
      row.companyName,
      industryLabel(row.industry) || "Not classified",
      row.shortPercent.toFixed(2),
      row.politicianCount,
      row.members
        .map((m) => (m.partyAb ? `${m.displayName} (${m.partyAb})` : m.displayName))
        .join("; "),
      SHORT_INTEREST_CSV_CAVEAT,
    ]),
  );
}

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 transition-transform ${expanded ? "rotate-90" : ""}`}
    >
      <path d="M6 3.5 10.5 8 6 12.5" />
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

export function ShortInterestOverlapExplorer({
  rows,
}: ShortInterestOverlapExplorerProps) {
  const controlsId = useId();
  const [search, setSearch] = useState("");
  const [industry, setIndustry] = useState("");
  const [minShort, setMinShort] = useState<number>(2);
  const [sortBy, setSortBy] = useState<OverlapSortKey>("short_percent");
  const [expandedCodes, setExpandedCodes] = useState<Record<string, boolean>>({});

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
      if (row.shortPercent < minShort) return false;
      if (industry && industryLabel(row.industry) !== industry) return false;
      if (normalizedSearch) {
        const codeMatch = row.stockCode.toLowerCase().includes(normalizedSearch);
        const nameMatch = row.companyName.toLowerCase().includes(normalizedSearch);
        const memberMatch = row.members.some((m) =>
          m.displayName.toLowerCase().includes(normalizedSearch),
        );
        if (!codeMatch && !nameMatch && !memberMatch) return false;
      }
      return true;
    });

    return matched.sort((a, b) => {
      if (sortBy === "member_count") {
        if (b.politicianCount !== a.politicianCount) {
          return b.politicianCount - a.politicianCount;
        }
        return b.shortPercent - a.shortPercent;
      }
      if (sortBy === "stock_code") {
        return a.stockCode.localeCompare(b.stockCode);
      }
      if (b.shortPercent !== a.shortPercent) {
        return b.shortPercent - a.shortPercent;
      }
      return b.politicianCount - a.politicianCount;
    });
  }, [rows, minShort, industry, normalizedSearch, sortBy]);

  const filtersActive = !!normalizedSearch || !!industry || minShort > 2;

  const toggleExpanded = (stockCode: string) => {
    setExpandedCodes((prev) => ({ ...prev, [stockCode]: !prev[stockCode] }));
  };

  const handleDownloadCsv = () => {
    const csv = buildShortInterestOverlapCsv(filteredRows);
    triggerCsvDownload("shorted-parliament-short-interest-overlap.csv", csv);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 items-end gap-2 [&>*]:min-w-0 sm:flex sm:flex-wrap">
        <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
          <label htmlFor={`${controlsId}-search`} className={FIELD_LABEL_CLASS}>
            Search company or member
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
              className={`${POLITICS_SEARCH_INPUT_CLASS} sm:w-64`}
              placeholder="Ticker, company or member…"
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
          <span className={FIELD_LABEL_CLASS}>Minimum short %</span>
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
            onChange={(e) => setSortBy(e.target.value as OverlapSortKey)}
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
              setMinShort(2);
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
        {rows.length === 1 ? "company" : "companies"} with ≥ {minShort}% company short
        interest and at least one parliamentary declaration.
      </p>

      {filteredRows.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          No companies match these filters. Widen the search, industry or minimum short-interest
          threshold — an empty result reflects these filters, not a statement about any
          member&rsquo;s register.
        </p>
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">
              ASX-listed companies with short interest that federal parliamentarians declare an
              interest in. The short percentage describes the company, not any holding.
            </caption>
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-2">
                  Company
                </th>
                <th scope="col" className="hidden py-2 pr-2 sm:table-cell">
                  Industry
                </th>
                <th scope="col" className="py-2 pr-2 text-right">
                  Company short interest
                </th>
                <th scope="col" className="py-2 text-right">
                  Members declaring
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row) => {
                const memberMatchesSearch =
                  !!normalizedSearch &&
                  row.members.some((m) =>
                    m.displayName.toLowerCase().includes(normalizedSearch),
                  );
                const isExpanded = Boolean(expandedCodes[row.stockCode]) || memberMatchesSearch;
                const detailId = `${controlsId}-detail-${row.stockCode}`;

                return (
                  <Fragment key={row.stockCode}>
                    <tr className="border-b transition-colors hover:bg-muted/40">
                      <th scope="row" className="py-2.5 pr-2 text-left font-normal">
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-controls={detailId}
                            aria-label={`${isExpanded ? "Collapse" : "Expand"} declaring members for ${row.stockCode}`}
                            onClick={() => toggleExpanded(row.stockCode)}
                            className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <ChevronIcon expanded={isExpanded} />
                          </button>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <Link
                                href={`/shorts/${row.stockCode}`}
                                prefetch={false}
                                className="font-medium hover:underline"
                              >
                                {row.stockCode}
                              </Link>
                              <Link
                                href={`/politicians/changes?stock=${encodeURIComponent(row.stockCode)}`}
                                prefetch={false}
                                className="text-[11px] text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground"
                              >
                                Register changes →
                              </Link>
                            </div>
                            <span className="block truncate text-[11px] text-muted-foreground">
                              {row.companyName}
                            </span>
                            {industryLabel(row.industry) ? (
                              <span className="block text-[10px] text-muted-foreground sm:hidden">
                                {industryLabel(row.industry)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </th>
                      <td className="hidden py-2.5 pr-2 text-xs text-muted-foreground sm:table-cell">
                        {industryLabel(row.industry) || "—"}
                      </td>
                      <td className="py-2.5 pr-2 text-right tabular-nums">
                        {row.shortPercent.toFixed(2)}%
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-muted-foreground">
                        <button
                          type="button"
                          onClick={() => toggleExpanded(row.stockCode)}
                          className="inline-flex items-center gap-1 underline decoration-dotted underline-offset-2 hover:text-foreground"
                        >
                          <span>{row.politicianCount}</span>
                          <span className="sr-only">
                            {row.politicianCount === 1 ? "member" : "members"} — toggle list
                          </span>
                        </button>
                      </td>
                    </tr>
                    {isExpanded ? (
                      <tr id={detailId} className="border-b bg-muted/20">
                        <td colSpan={4} className="px-3 py-3">
                          <div className="space-y-2.5">
                            {row.members.length > 0 ? (
                              <div className="space-y-1.5">
                                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                  Declaring parliamentarians ({row.members.length})
                                </p>
                                <ul className="flex flex-wrap gap-1.5">
                                  {row.members.map((member) => (
                                    <li key={member.slug}>
                                      <Link
                                        href={`/politicians/${member.slug}`}
                                        prefetch={false}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background px-2.5 py-1 text-xs hover:border-foreground/40 hover:underline"
                                      >
                                        {member.partyAb ? (
                                          <span
                                            aria-hidden="true"
                                            className="inline-flex h-4 items-center rounded bg-muted px-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
                                          >
                                            {member.partyAb}
                                          </span>
                                        ) : null}
                                        <span>{member.displayName}</span>
                                        {member.partyAb ? (
                                          <span className="sr-only">
                                            ({partyLabel(member.partyAb)})
                                          </span>
                                        ) : null}
                                      </Link>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : row.partyCounts.length > 0 ? (
                              <div className="space-y-1.5">
                                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                  Declaring members by party
                                </p>
                                <ul className="flex flex-wrap gap-1.5">
                                  {row.partyCounts.map((pc) => (
                                    <li
                                      key={pc.partyAb || pc.party}
                                      className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background px-2.5 py-0.5 text-xs text-muted-foreground"
                                    >
                                      {pc.partyAb ? (
                                        <span
                                          aria-hidden="true"
                                          className="inline-flex h-4 items-center rounded bg-muted px-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
                                        >
                                          {pc.partyAb}
                                        </span>
                                      ) : null}
                                      <span>{pc.party || partyLabel(pc.partyAb)}</span>
                                      <span className="tabular-nums font-medium text-foreground">
                                        {pc.politicianCount}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                Member breakdown is temporarily unavailable — open the company page
                                to view current declarations.
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-muted-foreground">
                              <Link
                                href={`/shorts/${row.stockCode}`}
                                prefetch={false}
                                className="underline decoration-dotted underline-offset-2 hover:text-foreground"
                              >
                                View {row.stockCode} short interest &amp; declarations →
                              </Link>
                              <Link
                                href={`/politicians/changes?stock=${encodeURIComponent(row.stockCode)}`}
                                prefetch={false}
                                className="underline decoration-dotted underline-offset-2 hover:text-foreground"
                              >
                                Recent register additions &amp; removals for {row.stockCode} →
                              </Link>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
