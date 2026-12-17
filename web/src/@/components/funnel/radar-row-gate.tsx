"use client";

import { trackGateHit } from "~/@/lib/funnel/funnel-analytics";
import type { FunnelTier, GateStage } from "~/@/lib/funnel/usage-meter";

export function visibleRadarRowLimit(tier: FunnelTier): number {
  if (tier === "premium") return Number.POSITIVE_INFINITY;
  if (tier === "free") return 40;
  return 15;
}

export function RadarRowGate({
  tier,
  totalRows,
  visibleRows,
  surfacePath,
  onOpenGate,
}: {
  tier: FunnelTier;
  totalRows: number;
  visibleRows: number;
  surfacePath: string;
  onOpenGate: (stage: Exclude<GateStage, "none">) => void;
}) {
  if (tier === "premium" || totalRows <= visibleRows) {
    return null;
  }

  const remaining = totalRows - visibleRows;
  const stage: Exclude<GateStage, "none"> = tier === "anonymous" ? "signin" : "premium";

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-primary/25 bg-card px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-0.5 text-xs">
        <p className="font-medium text-foreground">
          Showing top {visibleRows} of {totalRows} rows ({remaining} more available)
        </p>
        <p className="text-muted-foreground">
          {stage === "signin"
            ? "Sign in free to expand up to 40 rows and unlock 3 CSV exports every 30 days, or upgrade to Premium for all rows and unlimited exports."
            : "Upgrade to Premium to view all rows, download unlimited CSV exports, and set automated email alerts."}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          trackGateHit("radar_export", stage, surfacePath);
          onOpenGate(stage);
        }}
        className="inline-flex h-9 shrink-0 items-center justify-center rounded-md bg-primary px-3.5 font-mono text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
      >
        {stage === "signin" ? "Unlock more rows free →" : `Unlock all ${totalRows} rows →`}
      </button>
    </div>
  );
}
