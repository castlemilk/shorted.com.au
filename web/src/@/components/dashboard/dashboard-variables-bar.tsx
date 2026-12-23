"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Download, Globe, LayoutTemplate, RotateCcw, Share2, SlidersHorizontal } from "lucide-react";
import { type DashboardConfig, type DashboardVariables } from "~/@/types/dashboard";
import {
  DASHBOARD_PERIOD_OPTIONS,
  hasActiveVariables,
  normalizeDashboardVariables,
} from "~/@/lib/dashboard-variables";
import dynamic from "next/dynamic";
import { Button } from "~/@/components/ui/button";
import { cn } from "~/@/lib/utils";

const DashboardToolbarControls = dynamic(
  () =>
    import("~/@/components/dashboard/dashboard-toolbar-controls").then(
      (m) => m.DashboardToolbarControls,
    ),
  { ssr: false },
);

interface DashboardVariablesBarProps {
  variables: DashboardVariables;
  onChange: (next: DashboardVariables) => void;
  /** Optional current dashboard for portable JSON/YAML download. */
  exportableDashboard?: Pick<
    DashboardConfig,
    "name" | "description" | "variables" | "widgets"
  > | null;
  showTemplatesLink?: boolean;
  /** Show a 1-click "Publish to Community" action (for signed-in workspace owners). */
  showPublishAction?: boolean;
  /** Show Paprika Look selector and live client-side series cache telemetry controls. */
  showLookAndCacheControls?: boolean;
  className?: string;
}

const QUICK_TICKERS = ["BHP", "CBA", "PLS", "DRO", "BOE", "ZIP"];

export function DashboardVariablesBar({
  variables,
  onChange,
  exportableDashboard,
  showTemplatesLink = true,
  showPublishAction = false,
  showLookAndCacheControls = false,
  className,
}: DashboardVariablesBarProps) {
  const [tickerDraft, setTickerDraft] = useState(variables.ticker ?? "");
  const [exporting, setExporting] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishStatus, setPublishStatus] = useState<"idle" | "published" | "auth" | "error">("idle");

  const commitTicker = (raw: string) => {
    const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    setTickerDraft(clean);
    onChange(normalizeDashboardVariables({ ...variables, ticker: clean }));
  };

  const handleExportYaml = async () => {
    if (!exportableDashboard || exporting) return;
    setExporting(true);
    try {
      const { serializeDashboardYaml } = await import(
        "~/@/lib/dashboard-portability"
      );
      const yamlText = await serializeDashboardYaml(exportableDashboard);
      const blob = new Blob([yamlText], { type: "text/yaml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const slug = (exportableDashboard.name || "dashboard")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      a.href = url;
      a.download = `${slug || "shorted-dashboard"}.yaml`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!exportableDashboard || typeof window === "undefined") return;
    const { encodeShareableDashboard } = await import(
      "~/@/lib/dashboard-portability"
    );
    const token = encodeShareableDashboard({
      ...exportableDashboard,
      variables,
    });
    if (!token) return;
    const shareUrl = `${window.location.origin}/templates?share=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      window.prompt("Copy shareable dashboard link:", shareUrl);
    }
  };

  const handlePublishToCommunity = async () => {
    if (!exportableDashboard || publishing) return;
    setPublishing(true);
    setPublishStatus("idle");
    try {
      const res = await fetch("/api/community-dashboards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: exportableDashboard.name,
          description: exportableDashboard.description,
          variables,
          widgets: exportableDashboard.widgets,
          category: "Community",
        }),
      });
      if (res.status === 401) {
        setPublishStatus("auth");
      } else if (res.ok) {
        setPublishStatus("published");
        window.setTimeout(() => setPublishStatus("idle"), 4000);
      } else {
        setPublishStatus("error");
      }
    } catch {
      setPublishStatus("error");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card/60 px-3 py-2 text-xs",
        className,
      )}
      aria-label="Dashboard variables"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
          Variables
        </span>

        {/* $ticker */}
        <form
          className="inline-flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            commitTicker(tickerDraft);
          }}
        >
          <label
            htmlFor="dashboard-var-ticker"
            className="font-mono text-[11px] text-muted-foreground"
          >
            $ticker
          </label>
          <input
            id="dashboard-var-ticker"
            type="text"
            value={tickerDraft}
            onChange={(e) => setTickerDraft(e.target.value.toUpperCase().slice(0, 4))}
            onBlur={() => commitTicker(tickerDraft)}
            placeholder="e.g. BHP"
            className="h-7 w-20 rounded border bg-background px-2 font-mono text-xs uppercase text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <div className="hidden xl:inline-flex items-center gap-1">
            {QUICK_TICKERS.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => commitTicker(code)}
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors",
                  variables.ticker === code
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {code}
              </button>
            ))}
          </div>
        </form>

        {/* $period */}
        <div className="inline-flex items-center gap-1.5">
          <span className="font-mono text-[11px] text-muted-foreground">
            $period
          </span>
          <div className="inline-flex rounded-md border bg-background p-0.5">
            {DASHBOARD_PERIOD_OPTIONS.map((p) => {
              const active = variables.period === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() =>
                    onChange(
                      normalizeDashboardVariables({
                        ...variables,
                        period: active ? "" : p,
                      }),
                    )
                  }
                  className={cn(
                    "rounded px-2 py-0.5 font-mono text-[11px] uppercase transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p}
                </button>
              );
            })}
          </div>
        </div>

        {hasActiveVariables(variables) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={() => {
              setTickerDraft("");
              onChange({ ticker: "", sector: "", period: "" });
            }}
          >
            <RotateCcw className="h-3 w-3 mr-1" />
            Reset
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {showLookAndCacheControls && <DashboardToolbarControls />}
        {exportableDashboard && (
          <>
            {showPublishAction && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                disabled={publishing}
                onClick={() => void handlePublishToCommunity()}
                title="Publish a read-only copy of this desk to the /templates community gallery"
              >
                {publishStatus === "published" ? (
                  <>
                    <Check className="h-3 w-3 mr-1 text-emerald-500 uplift:text-gain" />
                    Published!
                  </>
                ) : (
                  <>
                    <Globe className="h-3 w-3 mr-1" />
                    {publishing
                      ? "Publishing…"
                      : publishStatus === "auth"
                        ? "Sign in to publish"
                        : "Publish to Community"}
                  </>
                )}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => void handleCopyShareLink()}
              title="Copy read-only shareable link to this dashboard"
            >
              {shareCopied ? (
                <>
                  <Check className="h-3 w-3 mr-1 text-emerald-500 uplift:text-gain" />
                  Link copied
                </>
              ) : (
                <>
                  <Share2 className="h-3 w-3 mr-1" />
                  Share link
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={exporting}
              onClick={() => void handleExportYaml()}
              title="Export portable YAML dashboard definition"
            >
              <Download className="h-3 w-3 mr-1" />
              {exporting ? "Exporting…" : "Export YAML"}
            </Button>
          </>
        )}
        {showTemplatesLink && (
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="h-7 px-2.5 text-xs"
          >
            <Link href="/templates">
              <LayoutTemplate className="h-3 w-3 mr-1" />
              Templates
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
