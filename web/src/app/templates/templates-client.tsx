"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Check, CopyPlus, Layers, Share2, ShieldAlert, X } from "lucide-react";
import { type DashboardTemplate } from "~/@/lib/dashboard-templates";
import { type DashboardVariables } from "~/@/types/dashboard";
import {
  decodeShareableDashboard,
  encodeShareableDashboard,
  type ImportedDashboardPayload,
} from "~/@/lib/dashboard-portability";
import { normalizeDashboardVariables } from "~/@/lib/dashboard-variables";
import { DashboardVariablesBar } from "~/@/components/dashboard/dashboard-variables-bar";
import { Button } from "~/@/components/ui/button";
import { Badge } from "~/@/components/ui/badge";
import { Skeleton } from "~/@/components/ui/skeleton";
import { cn } from "~/@/lib/utils";

const DashboardGrid = dynamic(
  () =>
    import("~/@/components/dashboard/dashboard-grid").then(
      (m) => m.DashboardGrid,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-6">
          <Skeleton className="h-[380px] w-full rounded-lg" />
        </div>
        <div className="col-span-12 lg:col-span-6">
          <Skeleton className="h-[380px] w-full rounded-lg" />
        </div>
      </div>
    ),
  },
);

export function TemplatesClient({
  templates,
}: {
  templates: readonly DashboardTemplate[];
}) {
  const [selectedId, setSelectedId] = useState<string>(
    templates[0]?.id ?? "asx-market-overview",
  );
  const selected = useMemo(
    () => templates.find((t) => t.id === selectedId) ?? templates[0]!,
    [templates, selectedId],
  );
  const [variables, setVariables] = useState<DashboardVariables>(
    () => selected.defaultVariables ?? { ticker: "", sector: "", period: "3m" },
  );
  const [sharedDashboard, setSharedDashboard] =
    useState<ImportedDashboardPayload | null>(null);
  const [sharedToken, setSharedToken] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [copiedShareLink, setCopiedShareLink] = useState(false);

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(templates.map((t) => t.category)))],
    [templates],
  );
  const filteredTemplates = useMemo(
    () =>
      categoryFilter === "All"
        ? templates
        : templates.filter((t) => t.category === categoryFilter),
    [templates, categoryFilter],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const shareParam = params.get("share");
    const templateParam = params.get("template");
    const tickerParam = params.get("ticker");
    const periodParam = params.get("period");

    if (shareParam) {
      let active = true;
      void decodeShareableDashboard(shareParam).then((decoded) => {
        if (!active || !decoded) return;
        setSharedDashboard(decoded);
        setSharedToken(shareParam);
        setVariables(
          normalizeDashboardVariables(
            decoded.variables ?? { ticker: "", sector: "", period: "3m" },
          ),
        );
      });
      return () => {
        active = false;
      };
    }

    if (templateParam) {
      const match = templates.find((t) => t.id === templateParam);
      if (match) {
        setSelectedId(match.id);
        setVariables(
          normalizeDashboardVariables({
            ...match.defaultVariables,
            ...(tickerParam ? { ticker: tickerParam } : {}),
            ...(periodParam ? { period: periodParam } : {}),
          }),
        );
      }
    }
  }, [templates]);

  const handleSelectTemplate = (tpl: DashboardTemplate) => {
    setSharedDashboard(null);
    setSharedToken(null);
    setSelectedId(tpl.id);
    setVariables(tpl.defaultVariables ?? { ticker: "", sector: "", period: "" });
    if (typeof window !== "undefined" && Boolean(window.location.search)) {
      window.history.replaceState({}, "", "/templates");
    }
  };

  const activeName = sharedDashboard?.name ?? selected.name;
  const activeDescription =
    sharedDashboard?.description && sharedDashboard.description.length > 0
      ? sharedDashboard.description
      : selected.description;
  const activeWidgets = sharedDashboard?.widgets ?? selected.widgets;
  const cloneHref = sharedToken
    ? `/dashboards?share=${encodeURIComponent(sharedToken)}`
    : `/dashboards?template=${encodeURIComponent(selected.id)}`;

  const handleCopyDeskShareLink = async () => {
    if (typeof window === "undefined") return;
    const token = encodeShareableDashboard({
      name: activeName,
      description: activeDescription,
      variables,
      widgets: activeWidgets,
    });
    if (!token) return;
    const url = `${window.location.origin}/templates?share=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedShareLink(true);
      window.setTimeout(() => setCopiedShareLink(false), 2000);
    } catch {
      window.history.replaceState({}, "", `/templates?share=${encodeURIComponent(token)}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Category filter bar + quick portfolio stress link */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter dashboard templates by category">
          {categories.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-card text-muted-foreground hover:text-foreground hover:border-primary/50",
                )}
              >
                {cat}
              </button>
            );
          })}
        </div>
        <Link
          href="/calculators?tab=portfolio"
          prefetch={false}
          className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors"
        >
          <ShieldAlert className="h-3.5 w-3.5 text-primary" aria-hidden />
          Stress-test your ASX portfolio
        </Link>
      </div>

      {/* Template gallery selector */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {filteredTemplates.map((tpl) => {
          const active = tpl.id === selected.id;
          return (
            <button
              key={tpl.id}
              id={tpl.id}
              type="button"
              onClick={() => handleSelectTemplate(tpl)}
              className={cn(
                "text-left rounded-lg border p-4 transition-all hover:border-primary/60",
                active
                  ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                  : "bg-card",
              )}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <Badge variant={active ? "default" : "secondary"} className="text-[10px]">
                  {tpl.category}
                </Badge>
                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Layers className="h-3 w-3" aria-hidden />
                  {tpl.widgets.length} panels
                </span>
              </div>
              <h2 className="font-semibold text-sm text-foreground">
                {tpl.name}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                {tpl.tagline}
              </p>
            </button>
          );
        })}
      </div>

      {/* Selected template or shared dashboard header + clone CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {sharedDashboard && (
              <Badge variant="default" className="text-[10px]">
                <Share2 className="h-3 w-3 mr-1" aria-hidden />
                Shared Dashboard (Read-Only)
              </Badge>
            )}
            <h3 className="text-base font-semibold text-foreground">
              {activeName}
            </h3>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {activeDescription}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {sharedDashboard && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleSelectTemplate(selected)}
            >
              <X className="h-3.5 w-3.5 mr-1" aria-hidden />
              Clear shared
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopyDeskShareLink}
          >
            {copiedShareLink ? (
              <Check className="h-3.5 w-3.5 mr-1.5 text-emerald-500" aria-hidden />
            ) : (
              <Share2 className="h-3.5 w-3.5 mr-1.5" aria-hidden />
            )}
            {copiedShareLink ? "Link copied" : "Share desk"}
          </Button>
          <Button asChild size="sm">
            <Link href={cloneHref}>
              <CopyPlus className="h-4 w-4 mr-1.5" />
              Clone to My Dashboard
            </Link>
          </Button>
        </div>
      </div>

      {/* Live variable bar, share link & YAML export */}
      <DashboardVariablesBar
        variables={variables}
        onChange={setVariables}
        showTemplatesLink={false}
        exportableDashboard={{
          name: activeName,
          description: activeDescription,
          variables,
          widgets: activeWidgets,
        }}
      />

      {/* Interactive read-only grid with synchronized crosshairs */}
      <DashboardGrid
        widgets={activeWidgets}
        variables={variables}
        isEditMode={false}
        onLayoutChange={() => undefined}
        onRemoveWidget={() => undefined}
        onEditWidget={() => undefined}
      />
    </div>
  );
}
