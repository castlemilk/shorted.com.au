"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Bell, Compass, Flame } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import {
  buildDislocationRows,
  QUADRANT_META,
  summarizeSectorDislocations,
  type DislocationInputStock,
  type DislocationQuadrant,
} from "~/@/lib/valuation/dislocation";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { cn } from "~/@/lib/utils";

interface DislocationMatrixCardProps {
  stocks: readonly DislocationInputStock[];
  asOf?: string | null;
}

const QUADRANT_PILL: Record<DislocationQuadrant, string> = {
  "squeeze-ignition":
    "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300 uplift:border-primary/30 uplift:bg-primary/10 uplift:text-primary",
  "crowded-capitulation":
    "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 uplift:border-loss/30 uplift:bg-loss/10 uplift:text-loss",
  "stealth-build":
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 uplift:border-warn/30 uplift:bg-warn/10 uplift:text-warn",
  "cover-rally":
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain",
  neutral: "border-border bg-muted/40 text-muted-foreground",
};

const QUADRANT_FILTERS: Array<{ key: "all" | DislocationQuadrant; label: string }> = [
  { key: "all", label: "All Dislocations" },
  { key: "squeeze-ignition", label: "Squeeze Ignition" },
  { key: "crowded-capitulation", label: "Crowded Sell-Off" },
  { key: "stealth-build", label: "Stealth Short Build" },
  { key: "cover-rally", label: "Active Short Covering" },
];

export function DislocationMatrixCard({
  stocks,
  asOf,
}: DislocationMatrixCardProps) {
  const [quadrantFilter, setQuadrantFilter] = useState<"all" | DislocationQuadrant>("all");
  const [sectorFilter, setSectorFilter] = useState<string>("All");

  const allRows = useMemo(() => buildDislocationRows(stocks), [stocks]);
  const sectorSummaries = useMemo(
    () => summarizeSectorDislocations(allRows),
    [allRows],
  );

  const quadrantCounts = useMemo(() => {
    const counts: Record<string, number> = {
      "squeeze-ignition": 0,
      "crowded-capitulation": 0,
      "stealth-build": 0,
      "cover-rally": 0,
    };
    for (const r of allRows) {
      if (r.quadrant in counts) counts[r.quadrant] = (counts[r.quadrant] ?? 0) + 1;
    }
    return counts;
  }, [allRows]);

  const filteredRows = useMemo(() => {
    return allRows
      .filter((r) => (quadrantFilter === "all" ? true : r.quadrant === quadrantFilter))
      .filter((r) => (sectorFilter === "All" ? true : r.industryDisplay === sectorFilter))
      .slice(0, 35);
  }, [allRows, quadrantFilter, sectorFilter]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Compass className="h-4 w-4 text-primary" aria-hidden />
            ASX Sector Momentum × Short-Interest Dislocation Matrix
          </CardTitle>
          <CardDescription className="text-xs">
            Cross-screens crowded ASX shorts against 1-month price momentum, 4-week
            short flow, and days-to-cover liquidity{asOf ? ` (ASIC as of ${asOf})` : ""}.
            Click any quadrant or sector below to isolate squeeze-ignition or
            crowded sell-off candidates.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* 4-Quadrant summary tiles */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(
              [
                "squeeze-ignition",
                "crowded-capitulation",
                "stealth-build",
                "cover-rally",
              ] as const
            ).map((q) => {
              const active = quadrantFilter === q;
              const meta = QUADRANT_META[q];
              return (
                <button
                  key={q}
                  type="button"
                  onClick={() => setQuadrantFilter(active ? "all" : q)}
                  className={cn(
                    "rounded-lg border p-3 text-left transition-all hover:border-primary/60",
                    active ? "border-primary bg-primary/5 ring-1 ring-primary/30" : "bg-card",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                        QUADRANT_PILL[q],
                      )}
                    >
                      {meta.label}
                    </span>
                    <span className="font-mono text-lg font-bold tabular-nums">
                      {quadrantCounts[q] ?? 0}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted-foreground leading-snug">
                    {meta.shortDesc}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Sector Rollup Strip */}
          {sectorSummaries.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  Sector Dislocation Rollup
                </span>
                {sectorFilter !== "All" && (
                  <button
                    type="button"
                    onClick={() => setSectorFilter("All")}
                    className="text-primary hover:underline text-[11px]"
                  >
                    Clear sector ({sectorFilter})
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSectorFilter("All")}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                    sectorFilter === "All"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-muted/30 text-muted-foreground hover:text-foreground",
                  )}
                >
                  All sectors ({allRows.length})
                </button>
                {sectorSummaries.slice(0, 10).map((sec) => {
                  const active = sectorFilter === sec.industry;
                  return (
                    <button
                      key={sec.industry}
                      type="button"
                      onClick={() => setSectorFilter(active ? "All" : sec.industry)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground font-medium"
                          : "bg-card text-muted-foreground hover:text-foreground hover:border-primary/50",
                      )}
                    >
                      {industryLabel(sec.industry) ?? sec.industry}{" "}
                      <span className="font-mono opacity-80">
                        {sec.avgShortPct.toFixed(1)}%
                      </span>
                      {sec.squeezeIgnitionCount > 0 && (
                        <span className="ml-1 font-mono text-orange-600 dark:text-orange-400 uplift:text-primary">
                          · {sec.squeezeIgnitionCount}🔥
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quadrant filter pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {QUADRANT_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setQuadrantFilter(f.key)}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs transition-colors",
                  quadrantFilter === f.key
                    ? "border-primary bg-primary/10 text-primary font-semibold"
                    : "bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Dislocation Table */}
          {filteredRows.length === 0 ? (
            <div className="rounded-lg border p-6 text-center text-xs text-muted-foreground">
              No ASX stocks match the selected quadrant and sector filter.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-muted-foreground border-b">
                  <tr>
                    <th className="py-2 px-3 text-left font-medium">Stock</th>
                    <th className="py-2 px-3 text-left font-medium hidden md:table-cell">
                      Sector
                    </th>
                    <th className="py-2 px-3 text-left font-medium">Regime</th>
                    <th className="py-2 px-3 text-right font-medium">Short %</th>
                    <th className="py-2 px-3 text-right font-medium">Δ 4w</th>
                    <th className="py-2 px-3 text-right font-medium">1m Price</th>
                    <th className="py-2 px-3 text-right font-medium hidden sm:table-cell">
                      DTC
                    </th>
                    <th className="py-2 px-3 text-right font-medium">Model</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredRows.map((row) => (
                    <tr key={row.stockCode} className="hover:bg-muted/20">
                      <td className="py-2 px-3">
                        <Link
                          href={`/shorts/${row.stockCode}`}
                          prefetch={false}
                          className="font-mono font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {row.stockCode}
                        </Link>
                        <div className="text-[11px] text-muted-foreground truncate max-w-[160px]">
                          {row.companyName}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-muted-foreground hidden md:table-cell">
                        {row.industryDisplay}
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={cn(
                            "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap",
                            QUADRANT_PILL[row.quadrant],
                          )}
                        >
                          {row.quadrantLabel}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">
                        {row.shortPct.toFixed(2)}%
                      </td>
                      <td
                        className={cn(
                          "py-2 px-3 text-right font-mono tabular-nums",
                          row.shortPctChange4w > 0
                            ? "text-rose-600 dark:text-rose-400 uplift:text-loss"
                            : row.shortPctChange4w < 0
                              ? "text-emerald-600 dark:text-emerald-400 uplift:text-gain"
                              : "text-muted-foreground",
                        )}
                      >
                        {row.shortPctChange4w > 0 ? "+" : ""}
                        {row.shortPctChange4w.toFixed(2)}pp
                      </td>
                      <td
                        className={cn(
                          "py-2 px-3 text-right font-mono tabular-nums",
                          row.priceChange1m > 0
                            ? "text-emerald-600 dark:text-emerald-400 uplift:text-gain"
                            : row.priceChange1m < 0
                              ? "text-rose-600 dark:text-rose-400 uplift:text-loss"
                              : "text-muted-foreground",
                        )}
                      >
                        {row.priceChange1m > 0 ? "+" : ""}
                        {row.priceChange1m.toFixed(1)}%
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-muted-foreground hidden sm:table-cell">
                        {row.daysToCover > 0 ? `${row.daysToCover.toFixed(1)}d` : "—"}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Link
                            href={`/shorts/${row.stockCode}/financials`}
                            prefetch={false}
                            title={`Open Reverse-DCF & tear sheet for ${row.stockCode}`}
                            className="inline-flex items-center gap-0.5 rounded border px-1.5 py-1 text-[11px] hover:bg-accent"
                          >
                            DCF
                            <ArrowUpRight className="h-3 w-3" aria-hidden />
                          </Link>
                          <Link
                            href={`/calculators?tab=squeeze&code=${encodeURIComponent(row.stockCode)}`}
                            prefetch={false}
                            title={`Run Squeeze Simulator for ${row.stockCode}`}
                            className="inline-flex items-center rounded border p-1 hover:bg-accent"
                          >
                            <Flame className="h-3 w-3 text-orange-500 uplift:text-primary" aria-hidden />
                          </Link>
                          <Link
                            href={`/alerts?stock=${encodeURIComponent(row.stockCode)}&threshold=${row.shortPct.toFixed(1)}`}
                            prefetch={false}
                            title={`Set alert for ${row.stockCode}`}
                            className="inline-flex items-center rounded border p-1 hover:bg-accent"
                          >
                            <Bell className="h-3 w-3" aria-hidden />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
