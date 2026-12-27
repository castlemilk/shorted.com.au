"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Activity, Palette, RefreshCw } from "lucide-react";
import {
  DASHBOARD_CHART_LOOKS,
  useDashboardChartLook,
} from "~/@/components/dashboard/dashboard-chart-look-context";
import {
  clearAllDashboardCaches,
  getDashboardCacheSummary,
  type DashboardCacheSummary,
} from "~/@/lib/dashboard-cache-telemetry";
import { Button } from "~/@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/@/components/ui/popover";
import { cn } from "~/@/lib/utils";

export function DashboardToolbarControls() {
  const { lookId, activeLook, setLookId } = useDashboardChartLook();
  const { data: session } = useSession();

  return (
    <>
      {/* Paprika Chart-Kit Studio Look selector */}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs gap-1.5"
            title="Switch dashboard chart palette"
          >
            <Palette className="h-3 w-3 text-muted-foreground" aria-hidden />
            <span className="inline-flex gap-0.5" aria-hidden>
              {activeLook.swatches.map((hex, i) => (
                <span
                  key={i}
                  className="h-2 w-2 rounded-[2px]"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </span>
            <span className="hidden sm:inline">{activeLook.label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-2">
          <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
            Chart palette
          </div>
          <div className="space-y-1 mt-1" role="group" aria-label="Dashboard chart palette">
            {DASHBOARD_CHART_LOOKS.map((look) => {
              const active = look.id === lookId;
              return (
                <button
                  key={look.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLookId(look.id)}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left transition-colors",
                    active
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-transparent hover:bg-muted/60 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-foreground">
                      {look.label}
                    </span>
                    <span className="block text-[10px] text-muted-foreground truncate">
                      {look.summary}
                    </span>
                  </span>
                  <span className="inline-flex gap-0.5 shrink-0" aria-hidden>
                    {look.swatches.map((hex, idx) => (
                      <span
                        key={idx}
                        className="h-2.5 w-2.5 rounded-[2px]"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>

      {/* How the site keeps its answers is for those who run it. */}
      {session?.user?.isAdmin && <CacheTelemetry />}
    </>
  );
}

/** Client-side SWR & coalescing cache telemetry. */
function CacheTelemetry() {
  const [cacheSummary, setCacheSummary] = useState<DashboardCacheSummary>(() =>
    getDashboardCacheSummary(),
  );
  const [cacheOpen, setCacheOpen] = useState(false);

  useEffect(() => {
    const refresh = () => setCacheSummary(getDashboardCacheSummary());
    refresh();
    const timer = window.setInterval(refresh, 4000);
    return () => window.clearInterval(timer);
  }, []);

  const hitPct = Math.round(cacheSummary.hitRate * 100);

  return (
    <Popover
      open={cacheOpen}
      onOpenChange={(open) => {
        setCacheOpen(open);
        if (open) setCacheSummary(getDashboardCacheSummary());
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs font-mono tabular-nums text-muted-foreground hover:text-foreground gap-1.5"
          title="Client-side chart series cache telemetry"
        >
          <Activity className="h-3 w-3 text-emerald-500" aria-hidden />
          {cacheSummary.totalLookups > 0
            ? `Cache ${hitPct}%`
            : `Cache · ${cacheSummary.entries}`}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3 text-xs">
        <div className="flex items-center justify-between mb-2">
          <div>
            <div className="font-semibold text-foreground">
              Dashboard Series Cache
            </div>
            <div className="text-[11px] text-muted-foreground">
              SWR + in-flight request coalescing
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => {
              clearAllDashboardCaches();
              setCacheSummary(getDashboardCacheSummary());
            }}
          >
            <RefreshCw className="h-3 w-3 mr-1" />
            Clear
          </Button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 rounded-md border bg-muted/30 p-2 mb-2.5 font-mono tabular-nums text-center">
          <div>
            <div className="text-[10px] text-muted-foreground">Hit Rate</div>
            <div className="font-semibold text-foreground">
              {cacheSummary.totalLookups > 0 ? `${hitPct}%` : "—"}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-muted-foreground">Saved RPCs</div>
            <div className="font-semibold text-emerald-600 dark:text-emerald-400">
              {cacheSummary.totalSaved}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-muted-foreground">Entries</div>
            <div className="font-semibold text-foreground">
              {cacheSummary.entries}
            </div>
          </div>
        </div>

        <div className="space-y-1 font-mono text-[11px] tabular-nums">
          {cacheSummary.buckets.map((bucket) => (
            <div
              key={bucket.label}
              className="flex items-center justify-between text-muted-foreground"
            >
              <span>{bucket.label}</span>
              <span>
                {bucket.entries} cached · {bucket.saved} saved
              </span>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
