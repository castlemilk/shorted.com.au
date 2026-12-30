"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useSubscription } from "~/@/hooks/use-subscription";
import { useCopied } from "~/@/hooks/use-copied";
import { usePricingContext } from "~/@/hooks/use-pricing-context";
import { PLANS, planAnnualSavingsPercent, type BillingInterval } from "~/@/config/pricing";
import { formatLocalCurrencyEstimate } from "~/@/lib/pricing/geo-pricing";
import {
  trackCheckoutStart,
  trackPricingIntervalToggle,
  trackPricingPppCopy,
  trackPricingView,
} from "~/@/lib/funnel/funnel-analytics";

/** What /pricing knows and does, for both looks: plan, billing interval, checkout and portal. */
export function usePricing() {
  const { data, status: authStatus } = useSession();
  const { isPremium: premium, isLoading: subLoading, failed, retry } = useSubscription();
  // The page's HTML knows no visitor. The session can answer before React has taken the HTML
  // over, and a first render with a member in it does not match: React then throws the page away.
  const [awake, setAwake] = useState(false);
  useEffect(() => setAwake(true), []);
  const session = awake ? data : null;
  const isPremium = awake && premium;
  /** The member may already pay: nothing is sold, and no plan is called theirs, until it is read. */
  const planUnknown = !!session && failed;
  const pricingCtx = usePricingContext();
  const [billingInterval, setBillingInterval] = useState<BillingInterval>("month");
  const intervalInitializedRef = useRef(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when Checkout refuses because a live subscription already exists. The
  // fix is the billing portal, not another checkout.
  const [alreadySubscribed, setAlreadySubscribed] = useState(false);
  const [checkoutCanceled, setCheckoutCanceled] = useState(false);
  const [autoCheckoutRequested, setAutoCheckoutRequested] = useState(false);
  const [requestedInterval, setRequestedInterval] =
    useState<BillingInterval | null>(null);
  const [pppDismissed, setPppDismissed] = useState(false);
  const promo = useCopied();
  const autoCheckoutTriggeredRef = useRef(false);

  const isLoading = !awake || authStatus === "loading" || subLoading;
  const annualReady = pricingCtx.annualAvailable.premium;
  const activeInterval: BillingInterval =
    annualReady && billingInterval === "year" ? "year" : "month";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const canceled = params.get("canceled") === "true";
    const wantCheckout = params.get("checkout") === "1";
    const urlInterval = params.get("interval");
    if (urlInterval === "year" || urlInterval === "annual") {
      setRequestedInterval("year");
    } else if (urlInterval === "month" || urlInterval === "monthly") {
      setRequestedInterval("month");
    }
    setCheckoutCanceled(canceled);
    setAutoCheckoutRequested(wantCheckout);
    trackPricingView(canceled);
  }, []);

  // Default to Annual once runtime pricing context confirms the annual Stripe
  // price is configured, unless the visitor explicitly chose monthly in URL.
  useEffect(() => {
    if (!pricingCtx.loaded || intervalInitializedRef.current) return;
    intervalInitializedRef.current = true;
    if (requestedInterval === "month") {
      setBillingInterval("month");
    } else if (pricingCtx.annualAvailable.premium) {
      setBillingInterval("year");
    }
  }, [pricingCtx.loaded, pricingCtx.annualAvailable.premium, requestedInterval]);

  const handleUpgrade = useCallback(
    async (source = "pricing", intervalOverride?: BillingInterval) => {
      const chosenInterval = intervalOverride ?? activeInterval;
      trackCheckoutStart({
        tier: "premium",
        interval: chosenInterval,
        source,
        pathname: "/pricing",
      });
      setCheckoutLoading(true);
      setError(null);
      setAlreadySubscribed(false);

      try {
        const response = await fetch("/api/stripe/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tier: "premium",
            interval: chosenInterval,
            source,
            returnUrl: "/pricing",
          }),
        });

        const data = (await response.json()) as {
          url?: string;
          error?: string;
          message?: string;
        };

        if (response.status === 409) {
          setAlreadySubscribed(true);
          throw new Error(
            data.message ?? "Checkout is not available. Contact support.",
          );
        }

        if (!response.ok) {
          throw new Error(data.error ?? "Failed to create checkout session");
        }

        if (data.url) {
          window.location.href = data.url;
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong");
        setCheckoutLoading(false);
      }
    },
    [activeInterval],
  );

  // Returning from `/signup?callbackUrl=/pricing?checkout=1...` auto-resumes Stripe Checkout once.
  useEffect(() => {
    if (
      !autoCheckoutRequested ||
      autoCheckoutTriggeredRef.current ||
      !pricingCtx.loaded ||
      isLoading ||
      !session ||
      planUnknown ||
      isPremium
    ) {
      return;
    }
    autoCheckoutTriggeredRef.current = true;
    const targetInterval: BillingInterval =
      requestedInterval === "month"
        ? "month"
        : pricingCtx.annualAvailable.premium
          ? "year"
          : "month";
    void handleUpgrade("pricing_post_signup", targetInterval);
  }, [
    autoCheckoutRequested,
    pricingCtx.loaded,
    pricingCtx.annualAvailable.premium,
    requestedInterval,
    isLoading,
    session,
    planUnknown,
    isPremium,
    handleUpgrade,
  ]);

  const handleManageSubscription = async () => {
    setPortalLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/stripe/portal", { method: "POST" });
      const data = (await response.json()) as { url?: string; error?: string };

      if (!response.ok) {
        throw new Error(data.error ?? "Failed to open portal");
      }

      if (data.url) {
        window.location.href = data.url;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setPortalLoading(false);
    }
  };

  const handleCopyPromo = async (code: string) => {
    trackPricingPppCopy(code);
    await promo.copy(code);
  };

  const freeFeatures = PLANS.free.features;
  const premiumFeatures = PLANS.premium.features;
  const savingsPct = planAnnualSavingsPercent("premium");
  const isAnnualSelected = activeInterval === "year";
  const displayedMonthlyCents = isAnnualSelected
    ? Math.round(PLANS.premium.annualAmountCents / 12)
    : PLANS.premium.amountCents;
  const localMonthlyHint = pricingCtx.localCurrency
    ? formatLocalCurrencyEstimate(displayedMonthlyCents, pricingCtx.localCurrency)
    : null;
  const signupCallback = `/pricing?checkout=1&interval=${activeInterval}`;

  const chooseInterval = (interval: BillingInterval) => {
    setBillingInterval(interval);
    trackPricingIntervalToggle(interval);
  };

  return {
    session,
    isPremium,
    planUnknown,
    readPlanAgain: retry,
    isLoading,
    pricingCtx,
    annualReady,
    isAnnualSelected,
    chooseInterval,
    checkoutLoading,
    portalLoading,
    error,
    alreadySubscribed,
    checkoutCanceled,
    pppDismissed,
    setPppDismissed,
    promoCopied: promo.copied !== null,
    promoFailed: promo.failed !== null,
    handleUpgrade,
    handleManageSubscription,
    handleCopyPromo,
    freeFeatures,
    premiumFeatures,
    savingsPct,
    localMonthlyHint,
    signupCallback,
  };
}
