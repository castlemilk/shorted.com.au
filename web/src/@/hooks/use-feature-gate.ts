"use client";

import { useCallback, useEffect, useState } from "react";
import {
  consumeFeatureUse,
  getCachedViewerTier,
  getFeatureUsage,
  resolveViewerTier,
  type FeatureUsageState,
  type FunnelTier,
  type GateStage,
  type MeteredFeatureKey,
} from "~/@/lib/funnel/usage-meter";

export interface UseFeatureGateResult {
  tier: FunnelTier;
  usage: FeatureUsageState;
  blockedGate: Exclude<GateStage, "none"> | null;
  /**
   * Checks remaining quota and consumes 1 use when allowed.
   * Returns `true` to proceed with the action, or `false` after opening the
   * sign-in / upgrade conversion prompt.
   */
  attemptUse: () => boolean;
  dismissGate: () => void;
}

export function useFeatureGate(feature: MeteredFeatureKey): UseFeatureGateResult {
  const [tier, setTier] = useState<FunnelTier>(() => getCachedViewerTier());

  useEffect(() => {
    let active = true;
    void resolveViewerTier().then((resolved) => {
      if (active) setTier(resolved);
    });
    return () => {
      active = false;
    };
  }, []);

  const [usage, setUsage] = useState<FeatureUsageState>(() =>
    getFeatureUsage(feature, tier),
  );
  const [blockedGate, setBlockedGate] = useState<Exclude<GateStage, "none"> | null>(
    null,
  );

  // Re-sync quota whenever auth/subscription tier resolves or changes
  useEffect(() => {
    setUsage(getFeatureUsage(feature, tier));
    if (tier === "premium") {
      setBlockedGate(null);
    }
  }, [feature, tier]);

  const attemptUse = useCallback(() => {
    const next = consumeFeatureUse(feature, tier);
    setUsage(next);
    if (!next.allowed && next.gate !== "none") {
      setBlockedGate(next.gate);
      return false;
    }
    setBlockedGate(null);
    return true;
  }, [feature, tier]);

  const dismissGate = useCallback(() => {
    setBlockedGate(null);
  }, []);

  return {
    tier,
    usage,
    blockedGate,
    attemptUse,
    dismissGate,
  };
}
