"use client";

import { useMemo, useState } from "react";
import { Check, Code2, Copy, ExternalLink, Image as ImageIcon } from "lucide-react";
import {
  buildEmbedSnippet,
  chartImageUrl,
  chartShareUrl,
  type EmbedTarget,
} from "~/@/lib/embed/snippet";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import type { ChartPeriod, ChartViewId } from "~/@/components/charts/chart-views";

type WidgetKind = "chart" | "top-shorts" | "basket" | "treemap" | "pulse";

const WIDGET_TABS: Array<{ id: WidgetKind; label: string }> = [
  { id: "chart", label: "Single Stock Chart" },
  { id: "top-shorts", label: "Top 20 Shorted Table" },
  { id: "basket", label: "Big-Four Bank Basket" },
  { id: "treemap", label: "Industry Heatmap" },
  { id: "pulse", label: "Market Pulse" },
];

const QUICK_TICKERS = ["LYC", "BHP", "PLS", "CBA", "PDN", "WTC"] as const;
const PERIODS: Array<{ id: ChartPeriod; label: string }> = [
  { id: "3m", label: "3M" },
  { id: "6m", label: "6M" },
  { id: "1y", label: "1Y" },
  { id: "2y", label: "2Y" },
];

function sanitizeTicker(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
  return cleaned.length >= 3 ? cleaned : "LYC";
}

export function PressEmbedBuilder() {
  const [kind, setKind] = useState<WidgetKind>("chart");
  const [tickerInput, setTickerInput] = useState("LYC");
  const [view, setView] = useState<ChartViewId>("combined");
  const [period, setPeriod] = useState<ChartPeriod>("1y");
  const [copiedKey, setCopiedKey] = useState<"html" | "image" | "share" | null>(null);

  const ticker = useMemo(() => sanitizeTicker(tickerInput), [tickerInput]);

  const target = useMemo<EmbedTarget>(() => {
    switch (kind) {
      case "chart":
        return { kind: "chart", code: ticker, view, period };
      case "top-shorts":
        return { kind: "top-shorts", limit: 20 };
      case "basket":
        return { kind: "basket", basket: "banks" };
      case "treemap":
        return { kind: "treemap", period: "3m" };
      case "pulse":
        return { kind: "pulse" };
    }
  }, [kind, ticker, view, period]);

  const snippet = useMemo(() => buildEmbedSnippet(target), [target]);
  const pngUrl = useMemo(
    () => (kind === "chart" ? chartImageUrl(ticker, view, period) : null),
    [kind, ticker, view, period],
  );
  const shareUrl = useMemo(
    () => (kind === "chart" ? chartShareUrl(ticker, view, period) : snippet.deepLink),
    [kind, ticker, view, period, snippet.deepLink],
  );

  async function copy(key: "html" | "image" | "share", value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore restricted clipboard environments
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-border/60 bg-card p-4 space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Embed widget type">
        {WIDGET_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={kind === tab.id}
            onClick={() => setKind(tab.id)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              kind === tab.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {kind === "chart" && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">ASX code</span>
            <input
              type="text"
              value={tickerInput}
              onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
              maxLength={4}
              aria-label="ASX stock code"
              className="w-20 rounded-md border border-border bg-background px-2 py-1 font-mono text-xs uppercase text-foreground"
            />
          </label>
          <div className="flex flex-wrap items-center gap-1">
            {QUICK_TICKERS.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setTickerInput(code)}
                className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                  ticker === code
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : "border-border/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                {code}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            {(
              [
                { id: "short", label: "Short %" },
                { id: "combined", label: "Price + Short %" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setView(opt.id)}
                className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                  view === opt.id
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : "border-border/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                  period === p.id
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : "border-border/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            HTML embed snippet (includes ASIC attribution &amp; link)
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copy("html", snippet.html)}
              className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-primary/20 transition-colors"
            >
              {copiedKey === "html" ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden />
              ) : (
                <Code2 className="h-3.5 w-3.5" aria-hidden />
              )}
              {copiedKey === "html" ? "Copied HTML" : "Copy embed HTML"}
            </button>
            {pngUrl && (
              <button
                type="button"
                onClick={() => void copy("image", pngUrl)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent transition-colors"
              >
                {copiedKey === "image" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden />
                ) : (
                  <ImageIcon className="h-3.5 w-3.5" aria-hidden />
                )}
                {copiedKey === "image" ? "Copied PNG URL" : "Copy 1200×630 PNG URL"}
              </button>
            )}
            <a
              href={safeExternalHref(shareUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              Open live
            </a>
          </div>
        </div>
        <pre className="overflow-x-auto rounded-md border border-border/60 bg-muted/40 p-3 font-mono text-xs text-foreground">
          <code>{snippet.html}</code>
        </pre>
        {pngUrl && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-border/40 bg-muted/20 px-3 py-2 text-xs">
            <span className="truncate font-mono text-muted-foreground">{pngUrl}</span>
            <button
              type="button"
              onClick={() => void copy("share", shareUrl)}
              className="inline-flex shrink-0 items-center gap-1 text-xs underline underline-offset-4 hover:text-foreground"
            >
              {copiedKey === "share" ? (
                <Check className="h-3 w-3 text-emerald-500" aria-hidden />
              ) : (
                <Copy className="h-3 w-3" aria-hidden />
              )}
              {copiedKey === "share" ? "Copied share link" : "Copy share link"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
