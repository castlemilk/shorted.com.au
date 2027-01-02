"use client";

import type { ShortLevels } from "~/@/lib/uplift/short-levels";
import { LazyFlow } from "../flow/lazy-flow";

/** The chart of short levels, once it comes near the screen. */
export function LevelsPanel() {
  return (
    <LazyFlow<ShortLevels>
      address="/api/short-levels"
      load={async () => (await import("./levels-flow")).LevelsFlow}
      usable={({ rows }) => rows?.length > 0}
      failed="The chart of short levels did not load. Every position is in the list below."
    />
  );
}
