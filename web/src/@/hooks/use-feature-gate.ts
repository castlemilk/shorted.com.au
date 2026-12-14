"use client";

import { useCallback, useEffect, useState } from "react";
import { trackGateHit } from "~/@/lib/funnel/funnel-analytics";
import {
  consumeFeatureUse,
  getCachedViewerTier,
  getFeatureLimit,
  getFeatureUsage,
  resolveViewerTier,
  type FeatureUsageState,
  type FunnelTier,
  type GateStage,
  type MeteredFeatureKey,
} from "~/@/lib/funnel/usage-meter";

function initialUsageState(feature: MeteredFeatureKey): FeatureUsageState {
  const limit = getFeatureLimit(feature, "anonymous");
  const isUnlimited = !Number.isFinite(limit);
  return {
    feature,
    tier: "anonymous",
    used: 0,
    limit,
    remaining: limit,
    isUnlimited,
    allowed: true,
    gate: "none",
  };
}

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
  // Always start from an SSR-deterministic state (no localStorage or module cache
  // reads during initial render) so hydration never hits React #418 when prior
  // browser usage exists in localStorage.
  const [tier, setTier] = useState<FunnelTier>("anonymous");
  const [usage, setUsage] = useState<FeatureUsageState>(() =>
    initialUsageState(feature),
  );
  const [blockedGate, setBlockedGate] = useState<Exclude<GateStage, "none"> | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    const initialTier = getCachedViewerTier();
    setTier(initialTier);
    setUsage(getFeatureUsage(feature, initialTier));
    if (initialTier === "premium") {
      setBlockedGate(null);
    }

    void resolveViewerTier().then((resolved) => {
      if (!active) return;
      setTier(resolved);
      setUsage(getFeatureUsage(feature, resolved));
      if (resolved === "premium") {
        setBlockedGate(null);
      }
    });
    return () => {
      active = false;
    };
  }, [feature]);

  const attemptUse = useCallback(() => {
    const next = consumeFeatureUse(feature, tier);
    setUsage(next);
    if (!next.allowed && next.gate !== "none") {
      setBlockedGate(next.gate);
      trackGateHit(feature, next.gate);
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
