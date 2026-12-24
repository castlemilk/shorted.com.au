"use client";

import dynamic from "next/dynamic";
import { isUpliftDocument, useUpliftLook } from "~/@/components/uplift/look";
import type { StrategyLevelsChartProps } from "./use-strategy-levels";

// The levels chart, client-only, for the Strategy tab and the Signals tab's
// evidence panel. It reads prices through Connect-RPC, so it is never rendered on
// the server. Its module starts loading as it runs in the browser, so the chunk
// is ready by the time either page mounts it. The placeholder is the full
// chart's height (the Strategy variant with its selector row). The Signals
// variant has no selector row, so it mounts shorter than the placeholder; that
// shift is accepted, and the panel below it is not fixed-height.
if (typeof window !== "undefined") {
  if (isUpliftDocument()) void import("~/@/components/uplift/chart/strategy-levels-chart");
  else void import("./strategy-levels-chart");
}

const CurrentChart = dynamic(
  () => import("./strategy-levels-chart").then((m) => m.StrategyLevelsChart),
  {
    ssr: false,
    loading: () => (
      <div className="h-[430px] animate-pulse rounded-lg bg-muted/40" />
    ),
  },
);

const UpliftChart = dynamic(
  () =>
    import("~/@/components/uplift/chart/strategy-levels-chart").then(
      (m) => m.UpliftStrategyLevelsChart,
    ),
  { ssr: false, loading: () => <span className="sh-pending sh-scp-wait" aria-hidden /> },
);

/** The chart for the look the page is served in (docs/web-ui-uplift.md). */
export function StrategyLevelsChart(props: StrategyLevelsChartProps) {
  return useUpliftLook() ? <UpliftChart {...props} /> : <CurrentChart {...props} />;
}
