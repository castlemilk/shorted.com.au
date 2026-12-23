"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Check,
  Download,
  FileText,
  Plus,
  Share2,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { planPricePerMonth } from "~/@/config/pricing";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import {
  FunnelGatePrompt,
  UsageMeterPill,
} from "~/@/components/funnel/funnel-gate-prompt";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import {
  analyzePortfolioShortRisk,
  buildPortfolioCsvReport,
  buildPortfolioMarkdownReport,
  decodePortfolioQuery,
  encodePortfolioQuery,
  normalizeTicker,
  parseHoldingsText,
  PORTFOLIO_PRESETS,
  type PortfolioHoldingInput,
  type PortfolioRiskTier,
  type PortfolioStockReference,
} from "~/@/lib/valuation/portfolio-stress";
import { cn } from "~/@/lib/utils";

interface PortfolioStressCardProps {
  references: readonly PortfolioStockReference[];
  asOf?: string | null;
  initialQueryHoldings?: string | null;
}

const RISK_STYLES: Record<PortfolioRiskTier, string> = {
  low: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain",
  moderate: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 uplift:border-info/30 uplift:bg-info/10 uplift:text-info",
  elevated: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 uplift:border-warn/30 uplift:bg-warn/10 uplift:text-warn",
  high: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 uplift:border-loss/30 uplift:bg-loss/10 uplift:text-loss",
};

const TIER_PILL: Record<string, string> = {
  low: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 uplift:bg-gain/10 uplift:text-gain",
  moderate: "bg-sky-500/10 text-sky-700 dark:text-sky-300 uplift:bg-info/10 uplift:text-info",
  elevated: "bg-amber-500/10 text-amber-700 dark:text-amber-300 uplift:bg-warn/10 uplift:text-warn",
  crowded: "bg-rose-500/10 text-rose-700 dark:text-rose-300 uplift:bg-loss/10 uplift:text-loss",
};

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function PortfolioStressCard({
  references,
  asOf,
  initialQueryHoldings,
}: PortfolioStressCardProps) {
  const refMap = useMemo(() => {
    const map = new Map<string, PortfolioStockReference>();
    for (const ref of references) {
      map.set(ref.code.toUpperCase(), ref);
    }
    return map;
  }, [references]);

  const [holdings, setHoldings] = useState<PortfolioHoldingInput[]>(() => {
    const decoded = decodePortfolioQuery(initialQueryHoldings);
    return decoded.length > 0 ? decoded : [...PORTFOLIO_PRESETS[0]!.holdings];
  });
  const [newCode, setNewCode] = useState("");
  const [newWeight, setNewWeight] = useState("15");
  const [pasteText, setPasteText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [crowdedShockPct, setCrowdedShockPct] = useState(20);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  const analysis = useMemo(
    () => analyzePortfolioShortRisk(holdings, refMap, crowdedShockPct),
    [holdings, refMap, crowdedShockPct],
  );

  const handleAddHolding = (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeTicker(newCode);
    const weight = Number(newWeight);
    if (!code || !Number.isFinite(weight) || weight <= 0) return;
    setHoldings((prev) => {
      const existingIdx = prev.findIndex((h) => h.code.toUpperCase() === code);
      if (existingIdx >= 0) {
        return prev.map((h, idx) =>
          idx === existingIdx ? { ...h, weight: h.weight + weight } : h,
        );
      }
      return [...prev, { code, weight }];
    });
    setNewCode("");
  };

  const handleApplyPaste = () => {
    const parsed = parseHoldingsText(pasteText);
    if (parsed.length > 0) {
      setHoldings(parsed);
      setPasteText("");
      setShowPaste(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (typeof window === "undefined") return;
    const encoded = encodePortfolioQuery(holdings);
    const url = `${window.location.origin}/calculators?tab=portfolio&h=${encodeURIComponent(encoded)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.history.replaceState({}, "", `/calculators?tab=portfolio&h=${encodeURIComponent(encoded)}`);
    }
  };

  const { tier, usage, blockedGate, attemptUse, dismissGate } = useFeatureGate(
    "portfolio_stress_export",
  );

  const handleCopyMarkdown = async () => {
    if (!attemptUse()) return;
    const md = buildPortfolioMarkdownReport(analysis, asOf);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      downloadTextFile("asx-portfolio-short-risk.md", md, "text/markdown;charset=utf-8");
    }
  };

  const handleDownloadCsv = () => {
    if (!attemptUse()) return;
    const csv = buildPortfolioCsvReport(analysis);
    downloadTextFile("asx-portfolio-short-risk.csv", csv, "text/csv;charset=utf-8");
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-primary" aria-hidden />
                ASX Portfolio Short-Exposure &amp; Crowding Stress-Tester
              </CardTitle>
              <CardDescription className="mt-1 text-xs">
                Match your ASX holdings against live ASIC T+4 short-interest and
                days-to-cover data{asOf ? ` (as of ${asOf})` : ""}. Weights
                normalize automatically from percentages or dollar amounts.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <UsageMeterPill usage={usage} />
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500 uplift:text-gain" aria-hidden />
                ) : (
                  <Share2 className="h-3.5 w-3.5" aria-hidden />
                )}
                {copiedLink ? "Link copied" : "Share portfolio"}
              </button>
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
              >
                {copiedMd ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500 uplift:text-gain" aria-hidden />
                ) : (
                  <FileText className="h-3.5 w-3.5" aria-hidden />
                )}
                {copiedMd ? "Copied MD" : "Copy Markdown"}
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                CSV
              </button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {blockedGate && (
            <FunnelGatePrompt
              feature="portfolio_stress_export"
              gate={blockedGate}
              used={usage.used}
              limit={usage.limit}
              onDismiss={dismissGate}
            />
          )}
          {/* Starter presets */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground font-medium">Presets:</span>
            {PORTFOLIO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setHoldings([...preset.holdings])}
                title={preset.description}
                className="rounded-full border bg-muted/40 px-2.5 py-1 text-xs hover:border-primary/60 hover:bg-primary/5 transition-colors"
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowPaste((v) => !v)}
              className="ml-auto rounded-md border px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/5 transition-colors"
            >
              {showPaste ? "Hide CSV/text import" : "Paste CSV / tickers"}
            </button>
          </div>

          {showPaste && (
            <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
              <label className="block text-xs text-muted-foreground">
                Paste one holding per line (e.g. <code className="font-mono">PLS 25</code>,{" "}
                <code className="font-mono">BHP, 35%</code>, or <code className="font-mono">CBA $20000</code>):
              </label>
              <textarea
                rows={4}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={"PLS 30\nLTR 25\nBHP 25\nWES 20"}
                className="w-full rounded-md border bg-background p-2 font-mono text-xs"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleApplyPaste}
                  className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Load holdings
                </button>
                <button
                  type="button"
                  onClick={() => setShowPaste(false)}
                  className="rounded-md border px-3 py-1.5 text-xs hover:bg-accent"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Add single holding form */}
          <form onSubmit={handleAddHolding} className="flex flex-wrap items-end gap-2 text-xs">
            <label className="space-y-1">
              <span className="text-muted-foreground">Add ASX Ticker</span>
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.toUpperCase().slice(0, 5))}
                placeholder="e.g. ZIP"
                className="block h-8 w-28 rounded-md border bg-background px-2.5 font-mono uppercase"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Weight / Value</span>
              <input
                type="number"
                min={0.1}
                step={1}
                value={newWeight}
                onChange={(e) => setNewWeight(e.target.value)}
                className="block h-8 w-24 rounded-md border bg-background px-2.5 font-mono"
              />
            </label>
            <button
              type="submit"
              className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Add
            </button>
          </form>

          {/* Summary KPI strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border bg-card p-3">
              <div className="text-[11px] text-muted-foreground">
                Weighted Short Interest
              </div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums">
                {analysis.weightedShortPct.toFixed(2)}%
              </div>
              <div className="mt-1">
                <span
                  className={cn(
                    "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                    RISK_STYLES[analysis.riskTier],
                  )}
                >
                  {analysis.riskTier} risk
                </span>
              </div>
            </div>

            <div className="rounded-lg border bg-card p-3">
              <div className="text-[11px] text-muted-foreground">
                Crowded Exposure (≥5% short)
              </div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums">
                {analysis.crowded5PctWeight.toFixed(1)}%
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground font-mono tabular-nums">
                ≥10% short: {analysis.crowded10PctWeight.toFixed(1)}%
              </div>
            </div>

            <div className="rounded-lg border bg-card p-3">
              <div className="text-[11px] text-muted-foreground">
                Weighted Days-to-Cover
              </div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums">
                {analysis.weightedDaysToCover !== null
                  ? `${analysis.weightedDaysToCover.toFixed(1)}d`
                  : "—"}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground font-mono tabular-nums">
                {analysis.maxDaysToCover !== null
                  ? `Max holding: ${analysis.maxDaysToCover.toFixed(1)}d`
                  : "Top-100 liquidity matched"}
              </div>
            </div>

            <div className="rounded-lg border bg-card p-3">
              <div className="text-[11px] text-muted-foreground">
                Crowded Shock Impact ({crowdedShockPct >= 0 ? "+" : ""}
                {crowdedShockPct}%)
              </div>
              <div
                className={cn(
                  "mt-1 text-xl font-bold font-mono tabular-nums",
                  analysis.crowdedShockImpactPct > 0
                    ? "text-emerald-600 dark:text-emerald-400 uplift:text-gain"
                    : analysis.crowdedShockImpactPct < 0
                      ? "text-rose-600 dark:text-rose-400 uplift:text-loss"
                      : "",
                )}
              >
                {analysis.crowdedShockImpactPct >= 0 ? "+" : ""}
                {analysis.crowdedShockImpactPct.toFixed(2)}%
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                Applied to ≥5% shorted weight
              </div>
            </div>
          </div>

          {/* Crowded shock stress slider */}
          <div className="rounded-lg border bg-muted/20 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex-1 min-w-[220px] space-y-1">
              <div className="flex justify-between">
                <label
                  htmlFor="crowded-shock-slider"
                  className="font-medium text-foreground"
                >
                  Crowded-Shorts Stress Move (squeeze rally or risk-off drawdown)
                </label>
                <span className="font-mono font-semibold tabular-nums">
                  {crowdedShockPct >= 0 ? "+" : ""}
                  {crowdedShockPct}%
                </span>
              </div>
              <input
                id="crowded-shock-slider"
                type="range"
                min={-40}
                max={60}
                step={5}
                value={crowdedShockPct}
                onChange={(e) => setCrowdedShockPct(Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {[-20, -10, 15, 30].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setCrowdedShockPct(v)}
                  className={cn(
                    "rounded border px-2 py-1 font-mono text-[11px]",
                    crowdedShockPct === v
                      ? "border-primary bg-primary/10 text-primary font-semibold"
                      : "bg-background hover:bg-accent",
                  )}
                >
                  {v > 0 ? `+${v}%` : `${v}%`}
                </button>
              ))}
            </div>
          </div>

          {/* Per-holding breakdown table */}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-muted-foreground border-b">
                <tr>
                  <th className="py-2 px-3 text-left font-medium">Stock</th>
                  <th className="py-2 px-3 text-right font-medium">Weight</th>
                  <th className="py-2 px-3 text-right font-medium">Short %</th>
                  <th className="py-2 px-3 text-right font-medium">DTC</th>
                  <th className="py-2 px-3 text-left font-medium">Tier</th>
                  <th className="py-2 px-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {analysis.holdings.map((row) => (
                  <tr key={row.code} className="hover:bg-muted/20">
                    <td className="py-2 px-3">
                      <Link
                        href={`/shorts/${row.code}`}
                        prefetch={false}
                        className="font-mono font-semibold text-foreground hover:text-primary hover:underline"
                      >
                        {row.code}
                      </Link>
                      {row.name !== row.code && (
                        <div className="text-[11px] text-muted-foreground truncate max-w-[180px]">
                          {row.name}
                        </div>
                      )}
                      {!row.isLiveMatched && (
                        <div className="text-[10px] text-muted-foreground">
                          Outside top-100 shorted — edit short % if needed
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      <input
                        type="number"
                        aria-label={`${row.code} weight`}
                        min={0.1}
                        step={1}
                        value={row.rawWeight}
                        onChange={(e) => {
                          const val = Math.max(0.1, Number(e.target.value) || 0.1);
                          setHoldings((prev) =>
                            prev.map((h) =>
                              h.code.toUpperCase() === row.code
                                ? { ...h, weight: val }
                                : h,
                            ),
                          );
                        }}
                        className="h-7 w-16 rounded border bg-background px-1.5 text-right font-mono text-xs"
                      />
                      <div className="text-[10px] text-muted-foreground">
                        {row.normalizedWeightPct.toFixed(1)}%
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {row.isLiveMatched ? (
                        <span className="font-semibold">
                          {row.shortPct.toFixed(2)}%
                        </span>
                      ) : (
                        <input
                          type="number"
                          aria-label={`${row.code} custom short percent`}
                          min={0}
                          max={100}
                          step={0.5}
                          value={row.shortPct}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setHoldings((prev) =>
                              prev.map((h) =>
                                h.code.toUpperCase() === row.code
                                  ? { ...h, customShortPct: val }
                                  : h,
                              ),
                            );
                          }}
                          className="h-7 w-16 rounded border bg-background px-1.5 text-right font-mono text-xs"
                        />
                      )}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-muted-foreground">
                      {row.daysToCover !== null ? `${row.daysToCover.toFixed(1)}d` : "—"}
                    </td>
                    <td className="py-2 px-3">
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium capitalize",
                          TIER_PILL[row.crowdingTier],
                        )}
                      >
                        {row.crowdingTier}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/alerts?stock=${encodeURIComponent(row.code)}&threshold=${row.shortPct.toFixed(1)}`}
                          prefetch={false}
                          title={`Set short alert for ${row.code}`}
                          className="inline-flex items-center gap-1 rounded border px-1.5 py-1 text-[11px] hover:bg-accent"
                        >
                          <Bell className="h-3 w-3" aria-hidden />
                          Alert
                        </Link>
                        <button
                          type="button"
                          aria-label={`Remove ${row.code}`}
                          onClick={() =>
                            setHoldings((prev) =>
                              prev.filter((h) => h.code.toUpperCase() !== row.code),
                            )
                          }
                          className="inline-flex items-center rounded border p-1 text-muted-foreground hover:text-destructive hover:border-destructive/50"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Contextual conversion bridge (Anonymous -> Free Account -> Premium Alerts) */}
          {tier !== "premium" && analysis.holdings.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-4 py-3 text-xs">
              {tier === "anonymous" ? (
                <>
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-primary font-semibold">
                      Free Account
                    </div>
                    <p className="text-muted-foreground">
                      Save your holdings in a persistent portfolio, raise export
                      limits to 5/30d and track daily ASIC shifts.
                    </p>
                  </div>
                  <Link
                    href="/signin?callbackUrl=%2Fcalculators%3Ftab%3Dportfolio"
                    prefetch={false}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
                  >
                    Sign in free
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </>
              ) : (
                <>
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-primary font-semibold">
                      Automated Monitoring · {planPricePerMonth("premium")}
                    </div>
                    <p className="text-muted-foreground">
                      Receive email alerts if{" "}
                      <span className="font-mono font-semibold text-foreground">
                        {analysis.holdings[0]?.code}
                      </span>{" "}
                      or any holding crosses your short-interest threshold, plus
                      unlimited exports.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={`/alerts?stock=${encodeURIComponent(analysis.holdings[0]?.code ?? "")}`}
                      prefetch={false}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
                    >
                      Set holding alert
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                    <Link
                      href="/pricing"
                      prefetch={false}
                      className="inline-flex h-8 items-center rounded-md border border-border bg-background px-2.5 font-mono text-xs font-medium hover:bg-muted transition-colors"
                    >
                      Plans
                    </Link>
                  </div>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
