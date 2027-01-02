"use client";

import type { OwnershipFlowData } from "~/@/lib/uplift/ownership-flow";
import { LazyFlow } from "../flow/lazy-flow";

/** The ownership flow chart, once it comes near the screen. */
export function OwnershipFlowPanel() {
  return (
    <LazyFlow<OwnershipFlowData>
      address="/api/ownership-flow"
      load={async () => (await import("./ownership-flow")).OwnershipFlow}
      usable={({ stakes }) => stakes?.length > 0}
      failed="The flow chart did not load. Every type of holder is in the chart below."
    />
  );
}
