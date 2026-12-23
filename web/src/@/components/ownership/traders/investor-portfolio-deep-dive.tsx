"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { industryLabel } from "@/lib/industry-placeholder";
import { registerHref } from "@/lib/ownership/kinds";
import { investorPct } from "@/lib/ownership/australian-investors";
import { safeExternalHref } from "@/lib/safe-external-href";
import type { PoliticianGiftEntryRow } from "@/lib/politics/gifts-types";
import { partyLabel } from "@/lib/politics/party-palette";
import { REPORT_ERROR_EMAIL } from "@/lib/report-error";

export interface InvestorHoldingSnapshot {
  code: string;
  company: string;
  filedName: string;
  filingSource: string;
  filingSourceLabel?: string;
  filingBasis?: "annual";
  asOf: string;
  current: {
    name: string;
    form: string;
    pct: number;
    date: string;
    votes?: string;
    source?: string;
  } | null;
  industry: string;
  tags: string[];
  marketCapAud: number | null;
  estimatedStakeAud: number | null;
  shortPercent: number | null;
  daysToCover: number | null;
}

export interface AecDonationCrossLink {
  donorName: string;
  totalCents: number;
  receiptCount: number;
  recipients: ReadonlyArray<{
    partyGroup: string;
    amountCents: number;
  }>;
}

export interface InvestorPortfolioDeepDiveProps {
  investorName: string;
  holdings: readonly InvestorHoldingSnapshot[];
  parliamentaryMentions?: readonly PoliticianGiftEntryRow[];
  parliamentaryQuery?: string;
  aecDonations?: readonly AecDonationCrossLink[];
  aecFinancialYear?: string;
  aecCensoringNote?: string;
}

type SortKey = "stake_value" | "voting_pct" | "short_pct" | "latest_date";

export function formatAudCompact(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value <= 0) return "-";
  if (value >= 1_000_000_000) {
    return `A$${(value / 1_000_000_000).toLocaleString("en-AU", {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2,
    })}B`;
  }
  if (value >= 1_000_000) {
    return `A$${(value / 1_000_000).toLocaleString("en-AU", {
      maximumFractionDigits: 1,
      minimumFractionDigits: 1,
    })}M`;
  }
  if (value >= 1_000) {
    return `A$${(value / 1_000).toLocaleString("en-AU", {
      maximumFractionDigits: 0,
    })}K`;
  }
  return `A$${Math.round(value).toLocaleString("en-AU")}`;
}

function formatShortPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "-";
  return `${value.toLocaleString("en-AU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

export function InvestorPortfolioDeepDive({
  investorName,
  holdings,
  parliamentaryMentions = [],
  parliamentaryQuery,
  aecDonations = [],
  aecFinancialYear,
  aecCensoringNote,
}: InvestorPortfolioDeepDiveProps) {
  const [sortBy, setSortBy] = useState<SortKey>("stake_value");

  const activeHoldings = useMemo(
    () => holdings.filter((h) => h.current !== null && h.current.pct > 0),
    [holdings],
  );

  const totalEstimatedAud = useMemo(() => {
    const valued = activeHoldings.filter(
      (h) => h.estimatedStakeAud !== null && h.estimatedStakeAud > 0,
    );
    if (valued.length === 0) return null;
    return valued.reduce((sum, h) => sum + (h.estimatedStakeAud ?? 0), 0);
  }, [activeHoldings]);

  const valuedCount = useMemo(
    () =>
      activeHoldings.filter(
        (h) => h.estimatedStakeAud !== null && h.estimatedStakeAud > 0,
      ).length,
    [activeHoldings],
  );

  const largestHolding = useMemo(() => {
    if (activeHoldings.length === 0) return null;
    return [...activeHoldings].sort((a, b) => {
      const valDiff = (b.estimatedStakeAud ?? -1) - (a.estimatedStakeAud ?? -1);
      if (valDiff !== 0) return valDiff;
      return (b.current?.pct ?? 0) - (a.current?.pct ?? 0);
    })[0]!;
  }, [activeHoldings]);

  const mostShorted = useMemo(() => {
    const shorted = activeHoldings.filter(
      (h) => h.shortPercent !== null && h.shortPercent > 0,
    );
    if (shorted.length === 0) return null;
    return [...shorted].sort(
      (a, b) => (b.shortPercent ?? 0) - (a.shortPercent ?? 0),
    )[0]!;
  }, [activeHoldings]);

  const allocationBars = useMemo(() => {
    const byTheme = new Map<
      string,
      { label: string; valueAud: number; count: number; codes: string[] }
    >();
    for (const h of activeHoldings) {
      const rawIndustry = industryLabel(h.industry) || "Other / Unclassified";
      const cur = byTheme.get(rawIndustry);
      const val = h.estimatedStakeAud ?? 0;
      if (cur) {
        cur.valueAud += val;
        cur.count += 1;
        cur.codes.push(h.code);
      } else {
        byTheme.set(rawIndustry, {
          label: rawIndustry,
          valueAud: val,
          count: 1,
          codes: [h.code],
        });
      }
    }
    return [...byTheme.values()].sort(
      (a, b) => b.valueAud - a.valueAud || b.count - a.count,
    );
  }, [activeHoldings]);

  const sortedHoldings = useMemo(() => {
    return [...holdings].sort((a, b) => {
      if (sortBy === "voting_pct") {
        return (b.current?.pct ?? -1) - (a.current?.pct ?? -1);
      }
      if (sortBy === "short_pct") {
        return (b.shortPercent ?? -1) - (a.shortPercent ?? -1);
      }
      if (sortBy === "latest_date") {
        return (b.current?.date ?? "").localeCompare(a.current?.date ?? "");
      }
      const valDiff = (b.estimatedStakeAud ?? -1) - (a.estimatedStakeAud ?? -1);
      if (valDiff !== 0) return valDiff;
      return (b.current?.pct ?? -1) - (a.current?.pct ?? -1);
    });
  }, [holdings, sortBy]);

  const topThemes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const h of activeHoldings) {
      for (const rawTag of h.tags) {
        const tag = rawTag.trim();
        if (!tag || /^ASX\d+$/i.test(tag)) continue;
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 6);
  }, [activeHoldings]);

  const reportErrorHref = `mailto:${REPORT_ERROR_EMAIL}?subject=${encodeURIComponent(
    `Investor dossier and parliamentary cross-link: ${investorName}`,
  )}`;

  if (holdings.length === 0 && parliamentaryMentions.length === 0) return null;

  return (
    <div className="space-y-6">
      {/* Portfolio Summary KPI Strip */}
      {activeHoldings.length > 0 ? (
        <section
          aria-label="Disclosed ASX portfolio snapshot"
          className="space-y-2"
        >
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4">
            <article className="bg-card p-3.5">
              <div className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                {formatAudCompact(totalEstimatedAud)}
              </div>
              <div className="mt-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">
                Est. disclosed ASX stakes
              </div>
              <div className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                {valuedCount > 0
                  ? `${valuedCount} of ${activeHoldings.length} valued at latest close`
                  : "Market cap unavailable"}
              </div>
            </article>

            <article className="bg-card p-3.5">
              <div className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                {activeHoldings.length}
              </div>
              <div className="mt-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">
                Active substantial stakes
              </div>
              <div className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                {holdings.length} tracked ASX{" "}
                {holdings.length === 1 ? "issuer" : "issuers"}
              </div>
            </article>

            <article className="bg-card p-3.5">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                  {largestHolding ? largestHolding.code : "-"}
                </span>
                {largestHolding?.current ? (
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    {investorPct(largestHolding.current.pct)}
                  </span>
                ) : null}
              </div>
              <div className="mt-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">
                Largest disclosed stake
              </div>
              <div className="mt-1 truncate text-[11px] tabular-nums text-muted-foreground">
                {largestHolding
                  ? largestHolding.estimatedStakeAud
                    ? `${formatAudCompact(largestHolding.estimatedStakeAud)} · ${largestHolding.company}`
                    : largestHolding.company
                  : "-"}
              </div>
            </article>

            <article className="bg-card p-3.5">
              {mostShorted ? (
                <>
                  <div className="flex items-baseline gap-2">
                    <Link
                      href={`/shorts/${mostShorted.code}`}
                      prefetch={false}
                      className="text-2xl font-semibold tabular-nums tracking-tight text-foreground hover:underline"
                    >
                      {mostShorted.code}
                    </Link>
                    <span className="text-xs font-medium tabular-nums text-amber-600 dark:text-amber-400 uplift:font-mono uplift:text-primary">
                      {formatShortPct(mostShorted.shortPercent)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">
                    Most shorted holding
                  </div>
                  <div className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                    {mostShorted.daysToCover !== null &&
                    mostShorted.daysToCover > 0
                      ? `${mostShorted.daysToCover.toFixed(1)} days to cover · ASIC`
                      : "Market-wide ASIC short interest"}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                    -
                  </div>
                  <div className="mt-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">
                    Most shorted holding
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    No active ASIC short position data
                  </div>
                </>
              )}
            </article>
          </div>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Estimated stake values multiply each issuer&rsquo;s latest ASX
            market capitalisation by the investor&rsquo;s last reported Form
            603/604 voting power. Covers disclosed ASX substantial holdings
            (&ge;5%) only; excludes private assets, unlisted companies, and
            sub-5% positions.
          </p>
        </section>
      ) : null}

      {/* Sector / Commodity Allocation & Thematic Footprint */}
      {activeHoldings.length > 1 && allocationBars.length > 0 ? (
        <section
          aria-label="Portfolio concentration and themes"
          className="rounded-xl border bg-card p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Sector concentration &amp; portfolio themes
            </h3>
            {topThemes.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {topThemes.map(([tag, count]) => (
                  <span
                    key={tag}
                    className="rounded-md border border-border/80 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground"
                  >
                    {tag}{" "}
                    <span className="tabular-nums opacity-75">({count})</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <ul className="mt-3 space-y-2.5">
            {allocationBars.map((bucket) => {
              const sharePct =
                totalEstimatedAud && totalEstimatedAud > 0 && bucket.valueAud > 0
                  ? Math.round((bucket.valueAud / totalEstimatedAud) * 100)
                  : Math.round((bucket.count / activeHoldings.length) * 100);
              return (
                <li key={bucket.label} className="space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground">
                      {bucket.label}{" "}
                      <span className="font-normal text-muted-foreground">
                        ({bucket.codes.join(", ")})
                      </span>
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {bucket.valueAud > 0
                        ? `${formatAudCompact(bucket.valueAud)} · ${sharePct}%`
                        : `${bucket.count} ${bucket.count === 1 ? "issuer" : "issuers"}`}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary/75"
                      style={{ width: `${Math.max(4, sharePct)}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* Deep-Dive Holdings Table */}
      {holdings.length > 0 ? (
        <section
          aria-label="Disclosed ASX holdings breakdown"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Disclosed ASX portfolio &amp; short-interest overlay
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                Sort
              </span>
              {(
                [
                  ["stake_value", "Est. value"],
                  ["voting_pct", "Voting %"],
                  ["short_pct", "Short %"],
                  ["latest_date", "Latest notice"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={sortBy === key}
                  onClick={() => setSortBy(key)}
                  className={`rounded-md border px-2 py-1 text-[11px] transition-[background-color,color,transform] active:scale-[0.96] ${
                    sortBy === key
                      ? "border-foreground/30 bg-muted font-medium text-foreground"
                      : "border-border bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="border-b bg-muted/35 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2.5 pl-4 pr-3 text-left font-medium">
                    Issuer / filed name
                  </th>
                  <th scope="col" className="py-2.5 px-3 text-right font-medium">
                    Voting power
                  </th>
                  <th scope="col" className="py-2.5 px-3 text-right font-medium">
                    Est. stake
                  </th>
                  <th scope="col" className="py-2.5 px-3 text-right font-medium">
                    ASIC short %
                  </th>
                  <th scope="col" className="py-2.5 pl-3 pr-4 text-right font-medium">
                    Latest source
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {sortedHoldings.map((h) => {
                  const safeCurrentSource = safeExternalHref(h.current?.source);
                  const safeFilingSource = safeExternalHref(h.filingSource);
                  const industry = industryLabel(h.industry);
                  return (
                    <tr
                      key={h.code}
                      className="align-top transition-colors hover:bg-muted/30"
                    >
                      <td className="py-3 pl-4 pr-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={registerHref(h.code)}
                            prefetch={false}
                            className="font-mono text-xs font-semibold text-primary underline-offset-4 hover:underline"
                          >
                            {h.code}
                          </Link>
                          {h.company ? (
                            <span className="font-medium text-foreground">
                              {h.company}
                            </span>
                          ) : null}
                          {industry ? (
                            <span className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {industry}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {h.current?.name ?? h.filedName}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                          <Link
                            href={`/shorts/${h.code}`}
                            prefetch={false}
                            className="hover:text-foreground hover:underline"
                          >
                            Short interest
                          </Link>
                          <span aria-hidden>·</span>
                          <Link
                            href={`/insider-trading/${h.code}`}
                            prefetch={false}
                            className="hover:text-foreground hover:underline"
                          >
                            Director trades
                          </Link>
                          <span aria-hidden>·</span>
                          <Link
                            href={registerHref(h.code)}
                            prefetch={false}
                            className="hover:text-foreground hover:underline"
                          >
                            Share register
                          </Link>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums">
                        {h.current ? (
                          <>
                            <div className="text-base font-semibold text-foreground">
                              {investorPct(h.current.pct)}
                            </div>
                            {h.current.votes ? (
                              <div className="text-[11px] text-muted-foreground">
                                {h.current.votes} votes
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            None current
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums">
                        <div className="font-medium text-foreground">
                          {formatAudCompact(h.estimatedStakeAud)}
                        </div>
                        {h.marketCapAud ? (
                          <div className="text-[11px] text-muted-foreground">
                            Mkt cap {formatAudCompact(h.marketCapAud)}
                          </div>
                        ) : null}
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums">
                        {h.shortPercent !== null ? (
                          <>
                            <Link
                              href={`/shorts/${h.code}`}
                              prefetch={false}
                              className={`font-medium hover:underline ${
                                h.shortPercent >= 5
                                  ? "text-amber-600 dark:text-amber-400 uplift:text-warn uplift-dark:text-warn"
                                  : "text-foreground"
                              }`}
                            >
                              {formatShortPct(h.shortPercent)}
                            </Link>
                            {h.daysToCover !== null && h.daysToCover > 0 ? (
                              <div className="text-[11px] text-muted-foreground">
                                {h.daysToCover.toFixed(1)} DTC
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </td>

                      <td className="py-3 pl-3 pr-4 text-right text-xs">
                        {h.current ? (
                          safeCurrentSource ? (
                            <a
                              href={safeCurrentSource}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary underline-offset-4 hover:underline"
                            >
                              {h.current.form
                                ? `Form ${h.current.form}`
                                : "ASX notice"}{" "}
                              ·{" "}
                              <time dateTime={h.current.date}>
                                {h.current.date}
                              </time>
                            </a>
                          ) : (
                            <span>
                              {h.current.form
                                ? `Form ${h.current.form}`
                                : "Filed"}{" "}
                              · {h.current.date}
                            </span>
                          )
                        ) : safeFilingSource ? (
                          <a
                            href={safeFilingSource}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary underline-offset-4 hover:underline"
                          >
                            {h.filingSourceLabel ?? "Prior filing"}
                          </a>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                        {h.asOf ? (
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            Read to {h.asOf}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {activeHoldings.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/20 px-4 py-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-medium text-foreground">
                  Track new Form 603 / 604 / 605 substantial-holder notices
                </p>
                <p className="text-muted-foreground">
                  Get notified when {investorName} or associates lodge a new ASX
                  substantial holding notice or short interest shifts on these
                  issuers.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {activeHoldings.slice(0, 4).map((h) => (
                  <Link
                    key={`alert-${h.code}`}
                    href={`/alerts?stock=${encodeURIComponent(h.code)}&condition=substantial-holder`}
                    prefetch={false}
                    className="inline-flex min-h-8 items-center rounded-md border bg-background px-2.5 py-1 font-mono text-[11px] font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                  >
                    Alert {h.code}
                  </Link>
                ))}
                <Link
                  href="/alerts?condition=substantial-holder"
                  prefetch={false}
                  className="inline-flex min-h-8 items-center rounded-md bg-primary px-3 py-1 font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  All filing alerts →
                </Link>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* AEC Transparency Register Cross-Links (Party Funding Receipts) */}
      {aecDonations.length > 0 ? (
        <section
          id="aec-funding-receipts"
          aria-label="AEC party funding receipts linked to this investor group"
          className="space-y-3 rounded-xl border bg-card p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                AEC party funding receipts
                {aecFinancialYear ? ` (FY ${aecFinancialYear})` : ""}
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Itemised receipts lodged with the Australian Electoral
                Commission under names associated with {investorName}&rsquo;s
                corporate group. Party funding is separate from individual
                parliamentarians&rsquo; Registers of Interests.
              </p>
            </div>
            <Link
              href="/politicians/donations"
              prefetch={false}
              className="shrink-0 text-xs text-primary underline underline-offset-4 hover:decoration-2"
            >
              Open AEC Funding Explorer →
            </Link>
          </div>

          <ul className="divide-y rounded-lg border bg-background">
            {aecDonations.map((row) => (
              <li
                key={row.donorName}
                className="flex flex-wrap items-start justify-between gap-3 p-3.5 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    {row.donorName}
                  </p>
                  {row.recipients.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {row.recipients.map((rec) => (
                        <span
                          key={`${row.donorName}-${rec.partyGroup}`}
                          className="rounded border border-border/80 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground"
                        >
                          {rec.partyGroup}:{" "}
                          <span className="font-mono text-foreground">
                            {formatAudCompact(rec.amountCents / 100)}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="text-right font-mono">
                  <p className="text-sm font-semibold text-foreground">
                    {formatAudCompact(row.totalCents / 100)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {row.receiptCount}{" "}
                    {row.receiptCount === 1 ? "receipt" : "receipts"}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <p className="text-[11px] text-muted-foreground">
            Source: Australian Electoral Commission Transparency Register (CC BY
            4.0).{aecCensoringNote ? ` ${aecCensoringNote}` : ""}
          </p>
        </section>
      ) : null}

      {/* Parliamentary Register Cross-Links (Items 11 & 12: Factual Juxtaposition) */}
      {parliamentaryMentions.length > 0 ? (
        <section
          id="parliamentary-register-mentions"
          aria-label="Parliamentary register declarations mentioning this investor"
          className="space-y-3 rounded-xl border bg-card p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Parliamentary gifts &amp; sponsored travel declarations
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Verbatim Register of Members&rsquo; and Senators&rsquo;
                Interests entries (Items 11 &amp; 12) whose text names{" "}
                {investorName} or their associated corporate group. Two separate
                public registers shown together; the parliamentary registers
                record what was declared, never monetary value.
              </p>
            </div>
            {parliamentaryQuery ? (
              <Link
                href={`/politicians/gifts?q=${encodeURIComponent(parliamentaryQuery)}`}
                prefetch={false}
                className="shrink-0 text-xs text-primary underline underline-offset-4 hover:decoration-2"
              >
                Open in Gifts Registry →
              </Link>
            ) : null}
          </div>

          <ul className="divide-y rounded-lg border bg-background">
            {parliamentaryMentions.map((entry, idx) => {
              const safePdf = safeExternalHref(entry.sourceUrl);
              return (
                <li
                  key={`${entry.slug}-${entry.itemNo}-${entry.declaredFrom}-${idx}`}
                  className="space-y-1.5 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <Link
                        href={`/politicians/${entry.slug}`}
                        prefetch={false}
                        className="text-sm font-medium text-foreground hover:underline"
                      >
                        {entry.displayName}
                      </Link>
                      {entry.partyAb ? (
                        <span className="text-muted-foreground">
                          · {partyLabel(entry.partyAb)}
                        </span>
                      ) : null}
                      {entry.chamber ? (
                        <span className="capitalize text-muted-foreground">
                          · {entry.chamber}
                        </span>
                      ) : null}
                    </div>
                    <span className="rounded border border-border/80 bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-foreground">
                      Item {entry.itemNo} · {entry.itemLabel}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-foreground">
                    {entry.declaredText}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>
                      {entry.holderLabel} ·{" "}
                      {entry.declaredFromKnown && entry.declaredFromLabel
                        ? `Declared ${entry.declaredFromLabel}`
                        : "Date not stated"}
                    </span>
                    {safePdf ? (
                      <a
                        href={safePdf}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline decoration-dotted underline-offset-2 hover:text-foreground"
                      >
                        APH register PDF ↗
                      </a>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          <p className="text-[11px] text-muted-foreground">
            Source: Registers of Members&rsquo; and Senators&rsquo; Interests,
            Parliament of Australia (© Commonwealth of Australia).{" "}
            <a
              href={reportErrorHref}
              className="underline decoration-dotted underline-offset-2 hover:text-foreground"
            >
              Report an error
            </a>
            .
          </p>
        </section>
      ) : null}
    </div>
  );
}
