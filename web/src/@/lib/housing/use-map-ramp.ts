"use client";

import { useUpliftLook } from "~/@/components/uplift/look";
import { upliftRamp, type ColorRamp } from "@/lib/housing/map-ramp";

/** The ramp a map paints with in the uplift. Undefined in the current look, where each scale keeps its own. */
export function useMapRamp(): ColorRamp | undefined {
  return useUpliftLook() ? upliftRamp : undefined;
}
