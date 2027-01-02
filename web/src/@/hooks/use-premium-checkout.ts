"use client";

import { useState } from "react";
import type { BillingInterval } from "~/@/config/pricing";
import { checkoutProblem } from "~/@/lib/billing-problem";
import { trackCheckoutStart } from "~/@/lib/funnel/funnel-analytics";

/**
 * Starts Stripe's checkout for Premium from a gate, and comes back to `returnUrl` after it. Only
 * the redesign uses it: `PremiumGate` keeps its own copy, so that today's checkout is untouched
 * until the redesign is the site.
 */
export function usePremiumCheckout(feature: string, pathname?: string | null) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkout = async (interval: BillingInterval, returnUrl: string) => {
    trackCheckoutStart({
      tier: "premium",
      interval,
      source: "premium_gate",
      feature,
      pathname: pathname ?? undefined,
    });
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tier: "premium",
          interval,
          source: "premium_gate",
          feature,
          returnUrl,
        }),
      });
      const data = (await response.json()) as { url?: string; error?: string; message?: string };
      if (response.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      setError(checkoutProblem(response.status, data));
    } catch {
      setError(checkoutProblem(0, {}));
    }
    setLoading(false);
  };

  return { checkout, loading, error };
}
