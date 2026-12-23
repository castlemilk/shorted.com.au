"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Bell, Download, ExternalLink, Search } from "lucide-react";
import {
  divergenceRowsToCsv,
  type DivergenceRow,
  type DivergenceSignalKind,
  type DivergenceSummary,
} from "~/@/lib/signals/divergence";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import {
  FunnelGatePrompt,
  UsageMeterPill,
} from "~/@/components/funnel/funnel-gate-prompt";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { cn } from "~/@/lib/utils";

type FilterKind = "all" | DivergenceSignalKind;

const FILTER_OPTIONS: ReadonlyArray<{
  id: FilterKind;
  label: string;
  description: string;
}> = [
  {
    id: "all",
    label: "All signals",
    description: "Every ASX stock with ≥ 2% short interest and recent substantial-holder filings.",
  },
  {
    id: "bullish_divergence",
    label: "Institutions buying vs. shorts",
    description: "Substantial holders or directors accumulating while short interest remains elevated.",
  },
  {
    id: "squeeze_fuel",
    label: "Shorts covering + buying",
    description: "Short positions falling while substantial holders are adding.",
  },
  {
    id: "bearish_alignment",
    label: "Shorts + holders exiting",
    description: "Substantial holders reducing or ceasing while short interest is elevated.",
  },
];

function signalBadgeClass(signal: DivergenceSignalKind): string {
  switch (signal) {
    case "squeeze_fuel":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 uplift:border-gain/40 uplift:bg-gain/10 uplift:text-gain";
    case "bullish_divergence":
      return "border-primary/50 bg-primary/10 text-foreground";
    case "bearish_alignment":
      return "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 uplift:border-loss/40 uplift:bg-loss/10 uplift:text-loss";
  }
}

function formatAudCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(0)}k`;
  return `$${Math.round(value)}`;
}

export function DivergenceExplorer({ summary }: { summary: DivergenceSummary }) {
  const [filter, setFilter] = useState<FilterKind>("all");
  const [query, setQuery] = useState("");
  const exportGate = useFeatureGate("divergence_export");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return summary.rows.filter((row) => {
      if (filter !== "all" && row.signal !== filter) return false;
      if (!q) return true;
      return (
        row.code.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.latestNotice.holder.toLowerCase().includes(q)
      );
    });
  }, [summary.rows, filter, query]);

  const handleExportCsv = () => {
    if (!exportGate.attemptUse()) return;
    const csv = divergenceRowsToCsv(filtered);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shorted-divergence-signals-${summary.shortAsOf ?? "latest"}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const countFor = (id: FilterKind): number => {
    switch (id) {
      case "all":
        return summary.counts.total;
      case "bullish_divergence":
        return summary.counts.bullishDivergence;
      case "squeeze_fuel":
        return summary.counts.squeezeFuel;
      case "bearish_alignment":
        return summary.counts.bearishAlignment;
    }
  };

  return (
    <div className="space-y-6">
      {/* Unified 4-column hairline stat ledger */}
      <dl className="grid grid-cols-2 divide-x divide-y divide-border/60 overflow-hidden rounded-md border border-border/60 bg-card sm:grid-cols-4 sm:divide-y-0">
        <div className="p-4">
          <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Matched stocks
          </dt>
          <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
            {summary.counts.total}
          </dd>
          <p className="mt-0.5 text-xs text-muted-foreground">
            ≥ 2% short with 90d filings
          </p>
        </div>
        <div className="p-4">
          <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Institutions vs. shorts
          </dt>
          <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-primary">
            {summary.counts.bullishDivergence}
          </dd>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Accumulating into elevated shorts
          </p>
        </div>
        <div className="p-4">
          <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Shorts covering + buying
          </dt>
          <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 uplift:text-gain">
            {summary.counts.squeezeFuel}
          </dd>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Falling shorts + institutional adds
          </p>
        </div>
        <div className="p-4">
          <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Shorts + holders exiting
          </dt>
          <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-rose-700 dark:text-rose-400 uplift:text-loss">
            {summary.counts.bearishAlignment}
          </dd>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Short pressure + register reduction
          </p>
        </div>
      </dl>

      {/* Filter rail + search + CSV export */}
      <div className="flex flex-col gap-3 border-b border-border/60 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="Filter divergence signals"
          className="flex flex-wrap items-center gap-1.5"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(opt.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1.5 font-mono text-xs transition-colors",
                  active
                    ? "border-primary bg-primary/15 font-medium text-foreground"
                    : "border-border/60 bg-card text-muted-foreground hover:border-border hover:text-foreground",
                )}
              >
                <span>{opt.label}</span>
                <span className="tabular-nums opacity-75">({countFor(opt.id)})</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex-1 sm:w-56 sm:flex-none">
            <span className="sr-only">Filter by ticker, company or holder</span>
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter ticker or holder..."
              className="h-8 w-full rounded-sm border border-border/70 bg-background pl-8 pr-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            />
          </label>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border/70 bg-card px-3 font-mono text-xs font-medium text-foreground transition-colors hover:border-primary/60 hover:bg-muted/40 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Export CSV
          </button>

          <UsageMeterPill usage={exportGate.usage} />
        </div>
      </div>

      {/* Inline progressive conversion prompt when CSV quota exhausted */}
      {exportGate.blockedGate ? (
        <FunnelGatePrompt
          gate={exportGate.blockedGate}
          feature="divergence_export"
          used={exportGate.usage.used}
          limit={exportGate.usage.limit}
          onDismiss={exportGate.dismissGate}
        />
      ) : null}

      {/* Ledger table */}
      {filtered.length === 0 ? (
        <div className="rounded-md border border-border/60 bg-card p-8 text-center">
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            No matching divergences
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Try switching signal category or clearing the search filter.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border/60 bg-card">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border/60 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
                <th scope="col" className="px-3.5 py-2.5 font-normal">
                  Stock
                </th>
                <th scope="col" className="px-3 py-2.5 font-normal">
                  Signal
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-normal">
                  Short %
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-normal">
                  Δ Shorts
                </th>
                <th scope="col" className="px-3 py-2.5 font-normal">
                  Latest substantial filing
                </th>
                <th scope="col" className="px-3 py-2.5 font-normal">
                  Directors (90d)
                </th>
                <th scope="col" className="px-3.5 py-2.5 text-right font-normal">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {filtered.map((row) => (
                <DivergenceTableRow key={row.code} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Honest methodology note */}
      <p className="font-mono text-[11px] leading-relaxed text-muted-foreground">
        Sources: ASIC daily short-position reports (T+4 publication lag
        {summary.shortAsOf ? `, latest ${summary.shortAsOf}` : ""}), ASX
        Forms 603/604/605 substantial-holder notices (trailing 90 days
        {summary.noticesAsOf ? `, latest ${summary.noticesAsOf}` : ""}), and ASX
        Appendix 3Y director-interest filings. Mechanical cross-reference only;
        not financial advice.
      </p>
    </div>
  );
}

function DivergenceTableRow({ row }: { row: DivergenceRow }) {
  const noticeUrl = safeExternalHref(row.latestNotice.url);
  const deltaClass =
    row.shortChangePp === null
      ? "text-muted-foreground"
      : row.shortChangePp > 0.05
        ? "text-rose-700 dark:text-rose-400 uplift:text-loss"
        : row.shortChangePp < -0.05
          ? "text-emerald-700 dark:text-emerald-400 uplift:text-gain"
          : "text-muted-foreground";

  return (
    <tr className="align-top transition-colors hover:bg-muted/25">
      <td className="px-3.5 py-3">
        <Link
          href={`/shorts/${row.code}/short-interest`}
          className="font-mono text-sm font-semibold text-foreground hover:text-primary hover:underline"
        >
          {row.code}
        </Link>
        <p className="mt-0.5 max-w-[180px] truncate text-xs text-muted-foreground">
          {row.name}
        </p>
      </td>
      <td className="px-3 py-3">
        <span
          className={cn(
            "inline-block rounded-sm border px-2 py-0.5 font-mono text-[11px]",
            signalBadgeClass(row.signal),
          )}
        >
          {row.signalLabel}
        </span>
      </td>
      <td className="px-3 py-3 text-right font-mono tabular-nums">
        <div className="font-semibold text-foreground">
          {row.shortPct.toFixed(2)}%
        </div>
        {row.daysToCover !== null ? (
          <div className="text-[11px] text-muted-foreground">
            {row.daysToCover.toFixed(1)}d DTC
          </div>
        ) : null}
      </td>
      <td className={cn("px-3 py-3 text-right font-mono tabular-nums", deltaClass)}>
        {row.shortChangePp !== null
          ? `${row.shortChangePp > 0 ? "+" : ""}${row.shortChangePp.toFixed(2)} pp`
          : "—"}
      </td>
      <td className="px-3 py-3">
        <div className="font-medium text-foreground">
          {row.latestNotice.holderHref ? (
            <Link
              href={row.latestNotice.holderHref}
              className="hover:text-primary hover:underline"
            >
              {row.latestNotice.holder}
            </Link>
          ) : (
            row.latestNotice.holder
          )}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-muted-foreground">
          <span className="capitalize">{row.latestNotice.event}</span>
          <span>·</span>
          <span className="tabular-nums">{row.latestNotice.votingPower}</span>
          {row.latestNotice.change ? (
            <>
              <span>·</span>
              <span className="tabular-nums">{row.latestNotice.change}</span>
            </>
          ) : null}
          <span>·</span>
          <span className="tabular-nums">{row.latestNotice.released}</span>
          {noticeUrl ? (
            <a
              href={noticeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-primary hover:underline"
            >
              ASX
              <ExternalLink className="h-2.5 w-2.5" aria-hidden />
            </a>
          ) : null}
        </div>
        {row.noticeCount > 1 ? (
          <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
            {row.noticeCount} substantial notices in 90d
          </p>
        ) : null}
      </td>
      <td className="px-3 py-3 font-mono text-[11px] tabular-nums">
        {row.directorActivity ? (
          <div>
            {row.directorActivity.buyCount90d > 0 ? (
              <span className="text-emerald-700 dark:text-emerald-400 uplift:text-gain">
                {row.directorActivity.buyCount90d} buy
                {row.directorActivity.buyCount90d > 1 ? "s" : ""}
              </span>
            ) : null}
            {row.directorActivity.buyCount90d > 0 &&
            row.directorActivity.sellCount90d > 0 ? (
              <span className="text-muted-foreground"> / </span>
            ) : null}
            {row.directorActivity.sellCount90d > 0 ? (
              <span className="text-rose-700 dark:text-rose-400 uplift:text-loss">
                {row.directorActivity.sellCount90d} sell
                {row.directorActivity.sellCount90d > 1 ? "s" : ""}
              </span>
            ) : null}
            {row.directorActivity.buyCount90d === 0 &&
            row.directorActivity.sellCount90d === 0 ? (
              <span className="text-muted-foreground">No 90d trades</span>
            ) : row.directorActivity.netBuyValueAud90d !== 0 ? (
              <div className="text-[10px] text-muted-foreground">
                Net {formatAudCompact(row.directorActivity.netBuyValueAud90d)}
              </div>
            ) : null}
          </div>
        ) : (
          <Link
            href={`/insider-trading/${row.code}`}
            className="text-muted-foreground hover:text-primary hover:underline"
          >
            3Y log →
          </Link>
        )}
      </td>
      <td className="px-3.5 py-3 text-right">
        <div className="inline-flex items-center justify-end gap-2 font-mono text-[11px]">
          <Link
            href={`/strategies/short-backtest?code=${row.code}`}
            className="text-muted-foreground hover:text-primary hover:underline"
          >
            Backtest
          </Link>
          <Link
            href={`/alerts?stock=${row.code}`}
            className="inline-flex items-center gap-1 rounded-sm border border-border/60 px-2 py-0.5 text-foreground hover:border-primary/60 hover:text-primary"
            aria-label={`Set short-interest alert for ${row.code}`}
          >
            <Bell className="h-3 w-3" aria-hidden />
            Alert
          </Link>
        </div>
      </td>
    </tr>
  );
}
