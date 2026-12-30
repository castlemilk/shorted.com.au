"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { industryLabel } from "@/lib/industry-placeholder";
import { FunnelGatePromptLazy } from "~/@/components/funnel/funnel-gate-prompt-lazy";
import { RadarRowGate, visibleRadarRowLimit } from "~/@/components/funnel/radar-row-gate";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import type { GateStage } from "~/@/lib/funnel/usage-meter";
import type { SqueezeRadarRow } from "~/server/radars";
import { useKept } from "~/@/components/uplift/page/use-kept";

type SortKey = "daysToCover" | "shortPercent" | "insiderBuys90d" | "grossShortPctT1";

function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function formatNum(v: number | null, suffix = "", digits = 1): string {
  if (v === null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(digits)}${suffix}`;
}

export function SqueezeRadarExplorer({
  items,
  methodology,
  failed = false,
}: {
  items: SqueezeRadarRow[];
  methodology: string;
  /** The read failed: the page has no list, which is not a list of none. */
  failed?: boolean;
}) {
  // A column of dashes says nothing. It comes back with its figures.
  const hasGross = useMemo(() => items.some((row) => row.grossShortPctT1 !== null), [items]);
  const [query, setQuery] = useKept("radar query", "");
  const [minShort, setMinShort] = useKept<number>("radar minShort", 2);
  const [minDtc, setMinDtc] = useKept<number>("radar minDtc", 0);
  const [onlyInsiderBuys, setOnlyInsiderBuys] = useKept("radar onlyInsiderBuys", false);
  const [sortBy, setSortBy] = useKept<SortKey>("radar sortBy", "daysToCover");
  const gate = useFeatureGate("radar_export");
  const [manualGate, setManualGate] = useState<Exclude<GateStage, "none"> | null>(null);
  const activeGate = gate.blockedGate ?? manualGate;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((row) => {
        if (row.shortPercent < minShort) return false;
        if (minDtc > 0 && (row.daysToCover === null || row.daysToCover < minDtc)) return false;
        if (onlyInsiderBuys && row.insiderBuys90d <= 0) return false;
        if (q) {
          const ind = (industryLabel(row.industry) ?? "").toLowerCase();
          if (
            !row.stockCode.toLowerCase().includes(q) &&
            !row.companyName.toLowerCase().includes(q) &&
            !ind.includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "shortPercent") return b.shortPercent - a.shortPercent;
        if (sortBy === "insiderBuys90d") {
          return b.insiderBuys90d - a.insiderBuys90d || b.shortPercent - a.shortPercent;
        }
        if (sortBy === "grossShortPctT1") {
          return (b.grossShortPctT1 ?? -1) - (a.grossShortPctT1 ?? -1) || b.shortPercent - a.shortPercent;
        }
        return (b.daysToCover ?? -1) - (a.daysToCover ?? -1) || b.shortPercent - a.shortPercent;
      });
  }, [items, query, minShort, minDtc, onlyInsiderBuys, sortBy]);

  const highDtcCount = useMemo(
    () => items.filter((r) => r.daysToCover !== null && r.daysToCover >= 10).length,
    [items],
  );
  const insiderBuyOverlap = useMemo(
    () => items.filter((r) => r.insiderBuys90d > 0).length,
    [items],
  );

  const rowLimit = visibleRadarRowLimit(gate.tier);
  const visibleRows = useMemo(
    () => (Number.isFinite(rowLimit) ? filtered.slice(0, rowLimit) : filtered),
    [filtered, rowLimit],
  );

  function exportCsv() {
    if (!gate.attemptUse()) return;
    const header = [
      "Stock",
      "Company",
      "Industry",
      "Short % (ASIC T+4)",
      "Short Shares",
      "20d Avg Volume",
      "Days to Cover",
      "T+1 Gross Short %",
      "Insider Buys (90d)",
      "Insider Sells (90d)",
      "Cash Runway (qtrs)",
      "Latest Short Date",
    ];
    const lines = [
      header.join(","),
      ...filtered.map((r) =>
        [
          r.stockCode,
          r.companyName,
          industryLabel(r.industry) ?? "",
          r.shortPercent.toFixed(2),
          r.reportedShortPositions,
          r.avgDailyVolume20d !== null ? Math.round(r.avgDailyVolume20d) : "",
          r.daysToCover !== null ? r.daysToCover.toFixed(2) : "",
          r.grossShortPctT1 !== null ? r.grossShortPctT1.toFixed(2) : "",
          r.insiderBuys90d,
          r.insiderSells90d,
          r.estimatedQuartersFunding !== null ? r.estimatedQuartersFunding.toFixed(1) : "",
          r.latestShortDate ?? "",
        ]
          .map(csvCell)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "shorted-asx-squeeze-radar.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Tracked (&ge;2% short)</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{failed ? "—" : items.length}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">&ge;10 Days-to-Cover</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{failed ? "—" : highDtcCount}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">With 90d Insider Buys</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{failed ? "—" : insiderBuyOverlap}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Matching</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{failed ? "—" : filtered.length}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3.5 text-xs">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter ticker, company, sector…"
          className="h-8 min-w-[200px] flex-1 rounded-md border bg-background px-2.5 text-xs"
          aria-label="Filter squeeze radar stocks"
        />
        <label className="flex items-center gap-1.5 text-muted-foreground">
          Min short %
          <select
            value={minShort}
            onChange={(e) => setMinShort(Number(e.target.value))}
            className="h-8 rounded-md border bg-background px-2 text-foreground"
          >
            <option value={2}>&ge;2%</option>
            <option value={5}>&ge;5%</option>
            <option value={8}>&ge;8%</option>
            <option value={10}>&ge;10%</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-muted-foreground">
          Min DTC
          <select
            value={minDtc}
            onChange={(e) => setMinDtc(Number(e.target.value))}
            className="h-8 rounded-md border bg-background px-2 text-foreground"
          >
            <option value={0}>Any</option>
            <option value={5}>&ge;5d</option>
            <option value={10}>&ge;10d</option>
            <option value={15}>&ge;15d</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-muted-foreground">
          Sort
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="h-8 rounded-md border bg-background px-2 text-foreground"
          >
            <option value="daysToCover">Days-to-Cover</option>
            <option value="shortPercent">Short Interest %</option>
            <option value="insiderBuys90d">90d Insider Buys</option>
            {hasGross && <option value="grossShortPctT1">T+1 Gross Short %</option>}
          </select>
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
          <input
            type="checkbox"
            checked={onlyInsiderBuys}
            onChange={(e) => setOnlyInsiderBuys(e.target.checked)}
            className="rounded border"
          />
          Insider buys only
        </label>
        <button
          type="button"
          onClick={exportCsv}
          disabled={filtered.length === 0}
          className="h-8 rounded-md border bg-background px-3 font-mono text-[11px] font-medium hover:bg-muted disabled:opacity-50"
        >
          Export CSV
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
          {failed
            ? "The radar’s figures did not load. Reload the page in a minute."
            : "No ASX stocks match the selected squeeze-radar filters."}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-muted/40 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5">Stock</th>
                <th className="px-3 py-2.5 text-right">Short %</th>
                <th className="px-3 py-2.5 text-right">Days-to-Cover</th>
                {hasGross && <th className="px-3 py-2.5 text-right">T+1 Gross</th>}
                <th className="px-3 py-2.5 text-right">90d Insiders</th>
                <th className="px-3 py-2.5 text-right">Cash Runway</th>
                <th className="px-3 py-2.5 text-right">Alert</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {visibleRows.map((row) => {
                const sector = industryLabel(row.industry);
                return (
                  <tr key={row.stockCode} className="hover:bg-muted/30">
                    <td className="px-3 py-2.5">
                      <Link
                        href={`/shorts/${row.stockCode}`}
                        prefetch={false}
                        className="font-mono font-semibold text-primary hover:underline"
                      >
                        {row.stockCode}
                      </Link>
                      <div className="text-[11px] text-muted-foreground line-clamp-1">
                        {row.companyName}
                        {sector ? ` · ${sector}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                      {row.shortPercent.toFixed(2)}%
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {formatNum(row.daysToCover, "d", 1)}
                    </td>
                    {hasGross && (
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                        {formatNum(row.grossShortPctT1, "%", 2)}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.insiderBuys90d > 0 ? (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          +{row.insiderBuys90d} buy{row.insiderBuys90d === 1 ? "" : "s"}
                        </span>
                      ) : row.insiderSells90d > 0 ? (
                        <span className="text-rose-600 dark:text-rose-400">
                          -{row.insiderSells90d} sell{row.insiderSells90d === 1 ? "" : "s"}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                      {row.estimatedQuartersFunding !== null
                        ? `${row.estimatedQuartersFunding.toFixed(1)}q`
                        : row.isCashFlowPositive
                          ? "CF+"
                          : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Link
                        href={`/alerts?stock=${encodeURIComponent(row.stockCode)}&condition=short-interest-rises&threshold=1`}
                        prefetch={false}
                        className="font-mono text-[11px] text-primary hover:underline"
                      >
                        Track →
                      </Link>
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
        totalRows={filtered.length}
        visibleRows={visibleRows.length}
        surfacePath="/squeeze-radar"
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

      <p className="text-[11px] leading-relaxed text-muted-foreground">{methodology}</p>
    </div>
  );
}
