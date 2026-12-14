"use client";

import { useEffect } from "react";
import { trackPurchaseComplete } from "~/@/lib/funnel/funnel-analytics";
import type { PaidPlanKey } from "./success-plan";

const STORAGE_PREFIX = "shorted_purchase_tracked:";

interface PurchaseTrackerProps {
  plan: PaidPlanKey;
  interval?: "month" | "year";
  confirmed: boolean;
  sessionId?: string;
}

/**
 * Emits a deduplicated GA4 `purchase` event once per checkout session on
 * `/subscribe/success`. Safe when sessionStorage or GA4 are unavailable.
 */
export function PurchaseTracker({
  plan,
  interval,
  confirmed,
  sessionId,
}: PurchaseTrackerProps) {
  useEffect(() => {
    const key = `${STORAGE_PREFIX}${sessionId ?? plan}`;
    try {
      if (window.sessionStorage.getItem(key) === "1") return;
      window.sessionStorage.setItem(key, "1");
    } catch {
      // Ignore restricted storage contexts
    }
    trackPurchaseComplete({
      tier: plan,
      interval,
      confirmed,
      transactionId: sessionId,
    });
  }, [plan, interval, confirmed, sessionId]);

  return null;
}
