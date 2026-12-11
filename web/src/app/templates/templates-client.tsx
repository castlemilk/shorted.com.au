"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { CopyPlus, Layers } from "lucide-react";
import { type DashboardTemplate } from "~/@/lib/dashboard-templates";
import { type DashboardVariables } from "~/@/types/dashboard";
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

  const handleSelectTemplate = (tpl: DashboardTemplate) => {
    setSelectedId(tpl.id);
    setVariables(tpl.defaultVariables ?? { ticker: "", sector: "", period: "" });
  };

  return (
    <div className="space-y-6">
      {/* Template gallery selector */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {templates.map((tpl) => {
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

      {/* Selected template header + clone CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-foreground">
            {selected.name}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {selected.description}
          </p>
        </div>
        <Button asChild size="sm">
          <Link href={`/dashboards?template=${encodeURIComponent(selected.id)}`}>
            <CopyPlus className="h-4 w-4 mr-1.5" />
            Clone to My Dashboard
          </Link>
        </Button>
      </div>

      {/* Live variable bar & YAML export */}
      <DashboardVariablesBar
        variables={variables}
        onChange={setVariables}
        showTemplatesLink={false}
        exportableDashboard={{
          name: selected.name,
          description: selected.description,
          variables,
          widgets: selected.widgets,
        }}
      />

      {/* Interactive read-only grid with synchronized crosshairs */}
      <DashboardGrid
        widgets={selected.widgets}
        variables={variables}
        isEditMode={false}
        onLayoutChange={() => undefined}
        onRemoveWidget={() => undefined}
        onEditWidget={() => undefined}
      />
    </div>
  );
}
