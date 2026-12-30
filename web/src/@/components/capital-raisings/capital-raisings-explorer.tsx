"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { industryLabel } from "@/lib/industry-placeholder";
import { safeExternalHref } from "@/lib/safe-external-href";
import { FunnelGatePromptLazy } from "~/@/components/funnel/funnel-gate-prompt-lazy";
import { RadarRowGate, visibleRadarRowLimit } from "~/@/components/funnel/radar-row-gate";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import type { GateStage } from "~/@/lib/funnel/usage-meter";
import type { CapitalRaisingRow, CapitalRaisingType } from "~/server/radars";
import { useKept } from "~/@/components/uplift/page/use-kept";

const TYPE_LABELS: Record<CapitalRaisingType, string> = {
  placement: "Placement",
  spp: "SPP",
  entitlement_offer: "Entitlement Offer",
  appendix_3b: "Appendix 3B",
  trading_halt_raising: "Raising Halt",
};

function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function CapitalRaisingsExplorer({
  items,
  methodology,
  failed = false,
}: {
  items: CapitalRaisingRow[];
  methodology: string;
  /** The read failed: the page has no list, which is not a list of none. */
  failed?: boolean;
}) {
  const [query, setQuery] = useKept("raisings query", "");
  const [typeFilter, setTypeFilter] = useKept<string>("raisings typeFilter", "all");
  const [onlyShorted, setOnlyShorted] = useKept("raisings onlyShorted", false);
  const gate = useFeatureGate("radar_export");
  const [manualGate, setManualGate] = useState<Exclude<GateStage, "none"> | null>(null);
  const activeGate = gate.blockedGate ?? manualGate;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((row) => {
      if (typeFilter !== "all" && row.raisingType !== typeFilter) return false;
      if (onlyShorted && (row.shortPercent === null || row.shortPercent < 1)) return false;
      if (q) {
        const ind = (industryLabel(row.industry) ?? "").toLowerCase();
        if (
          !row.stockCode.toLowerCase().includes(q) &&
          !row.companyName.toLowerCase().includes(q) &&
          !row.headline.toLowerCase().includes(q) &&
          !ind.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [items, query, typeFilter, onlyShorted]);

  const shortedRaisers = useMemo(
    () => items.filter((r) => r.shortPercent !== null && r.shortPercent >= 1).length,
    [items],
  );
  const lowRunwayRaisers = useMemo(
    () =>
      items.filter(
        (r) => r.estimatedQuartersFunding !== null && r.estimatedQuartersFunding < 2,
      ).length,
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
      "Date",
      "Stock",
      "Company",
      "Industry",
      "Type",
      "Headline",
      "Short % (ASIC T+4)",
      "Cash Runway (qtrs)",
      "ASX Filing URL",
    ];
    const lines = [
      header.join(","),
      ...filtered.map((r) =>
        [
          r.announcementDate,
          r.stockCode,
          r.companyName,
          industryLabel(r.industry) ?? "",
          TYPE_LABELS[r.raisingType],
          r.headline,
          r.shortPercent !== null ? r.shortPercent.toFixed(2) : "",
          r.estimatedQuartersFunding !== null ? r.estimatedQuartersFunding.toFixed(1) : "",
          safeExternalHref(r.sourceUrl) ?? "",
        ]
          .map(csvCell)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "shorted-asx-capital-raisings.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">90d Raising Events</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{failed ? "—" : items.length}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Shorted (&ge;1%)</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{failed ? "—" : shortedRaisers}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">&lt;2 Qtrs Runway</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{failed ? "—" : lowRunwayRaisers}</p>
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
          placeholder="Filter ticker, company, headline…"
          className="h-8 min-w-[200px] flex-1 rounded-md border bg-background px-2.5 text-xs"
          aria-label="Filter capital raising events"
        />
        <label className="flex items-center gap-1.5 text-muted-foreground">
          Type
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-8 rounded-md border bg-background px-2 text-foreground"
          >
            <option value="all">All types</option>
            <option value="placement">Placement</option>
            <option value="spp">Share Purchase Plan</option>
            <option value="entitlement_offer">Entitlement Offer</option>
            <option value="appendix_3b">Appendix 3B</option>
            <option value="trading_halt_raising">Raising Halt</option>
          </select>
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
          <input
            type="checkbox"
            checked={onlyShorted}
            onChange={(e) => setOnlyShorted(e.target.checked)}
            className="rounded border"
          />
          Shorted &ge;1% only
        </label>
        <button
          type="button"
          onClick={exportCsv}
          disabled={filtered.length === 0}
          className="h-8 rounded-md border bg-background px-3 font-mono text-[11px] font-medium hover:bg-muted disabled:opacity-50"
        >
          Export CSV
        </button>
        <Link
          href="/alerts?condition=capital-raising"
          prefetch={false}
          className="inline-flex h-8 items-center rounded-md border border-primary/40 bg-primary/10 px-3 font-mono text-[11px] font-medium text-foreground transition-colors hover:bg-primary/20"
        >
          Set Raising Alert →
        </Link>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
          {failed
            ? "The announcements did not load. Reload the page in a minute."
            : "No ASX capital raising announcements match your current filter."}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-muted/40 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5">Date</th>
                <th className="px-3 py-2.5">Stock</th>
                <th className="hidden px-3 py-2.5 sm:table-cell">Type</th>
                <th className="hidden px-3 py-2.5 sm:table-cell">Announcement</th>
                <th className="px-3 py-2.5 text-right">Short %</th>
                <th className="px-2 py-2.5 text-right sm:px-3">Runway</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {visibleRows.map((row, idx) => {
                const sector = industryLabel(row.industry);
                const href = safeExternalHref(row.sourceUrl);
                const announcement = href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-foreground hover:text-primary hover:underline line-clamp-2"
                  >
                    {row.headline} ↗
                  </a>
                ) : (
                  <span className="text-foreground line-clamp-2">{row.headline}</span>
                );
                return (
                  <tr key={`${row.stockCode}-${row.announcementDate}-${idx}`} className="align-top hover:bg-muted/30 sm:align-middle">
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                      {row.announcementDate}
                    </td>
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
                      {/* On a phone the announcement is what the row is about, so it does not wait past the edge. */}
                      <div className="mt-1.5 space-y-1 sm:hidden">
                        <span className="rounded border border-border/80 px-1.5 py-0.5 font-mono text-[10px]">
                          {TYPE_LABELS[row.raisingType]}
                        </span>
                        <div>{announcement}</div>
                      </div>
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-2.5 sm:table-cell">
                      <span className="rounded border border-border/80 px-1.5 py-0.5 font-mono text-[10px]">
                        {TYPE_LABELS[row.raisingType]}
                      </span>
                    </td>
                    <td className="hidden max-w-md px-3 py-2.5 sm:table-cell">{announcement}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.shortPercent !== null ? `${row.shortPercent.toFixed(2)}%` : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                      {row.estimatedQuartersFunding !== null
                        ? `${row.estimatedQuartersFunding.toFixed(1)}q`
                        : row.isCashFlowPositive
                          ? "CF+"
                          : "—"}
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
        surfacePath="/capital-raisings"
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
