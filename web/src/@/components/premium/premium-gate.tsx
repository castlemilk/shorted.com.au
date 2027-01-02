"use client";

import React, { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useSubscription } from "~/@/hooks/use-subscription";
import { ArrowRight, Lock, LoaderCircle } from "lucide-react";
import { Button } from "~/@/components/ui/button";
import Link from "next/link";
import { checkoutProblem } from "~/@/lib/billing-problem";
import { usePublicPathname } from "~/@/lib/uplift/use-public-pathname";
import { cn } from "~/@/lib/utils";
import {
  planAnnualPerMonth,
  planAnnualPrice,
  planAnnualSavingsPercent,
  planPricePerMonth,
  type BillingInterval,
} from "~/@/config/pricing";
import { usePricingContext } from "~/@/hooks/use-pricing-context";
import {
  trackCheckoutStart,
  trackGateCtaClick,
  trackGateHit,
} from "~/@/lib/funnel/funnel-analytics";

interface PremiumGateProps {
  /** Feature name for display */
  feature: string;
  /** True when the name is a plural, such as "Alerts". */
  plural?: boolean;
  children: React.ReactNode;
  /** Optional preview content shown behind the blur */
  fallback?: React.ReactNode;
  /** Render as inline overlay (default) or full-page block */
  variant?: "overlay" | "card";
}

export function PremiumGate({
  feature,
  plural = false,
  children,
  fallback,
  variant = "overlay",
}: PremiumGateProps) {
  const { data: session, status: authStatus } = useSession();
  const { isPremium, isLoading, failed, retry } = useSubscription();
  const pathname = usePublicPathname();
  const pricingCtx = usePricingContext();
  const annualReady = pricingCtx.annualAvailable.premium;
  const [interval, setInterval] = useState<BillingInterval>("month");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const trackedGateRef = useRef<string | null>(null);

  useEffect(() => {
    if (pricingCtx.loaded && pricingCtx.annualAvailable.premium) {
      setInterval("year");
    }
  }, [pricingCtx.loaded, pricingCtx.annualAvailable.premium]);

  const activeInterval: BillingInterval =
    annualReady && interval === "year" ? "year" : "month";
  const savingsPct = planAnnualSavingsPercent("premium");

  const qs = typeof window !== "undefined" ? window.location.search : "";
  const callbackUrl = qs ? `${pathname}${qs}` : pathname;
  const activeGate: "signin" | "premium" | null =
    authStatus === "loading" || isLoading || (session && (isPremium || failed))
      ? null
      : !session
        ? "signin"
        : "premium";

  useEffect(() => {
    if (!activeGate) return;
    const key = `${feature}:${activeGate}:${pathname}`;
    if (trackedGateRef.current === key) return;
    trackedGateRef.current = key;
    trackGateHit(feature, activeGate, pathname);
  }, [activeGate, feature, pathname]);

  const handleDirectCheckout = async () => {
    trackGateCtaClick(feature, "premium", "checkout", pathname);
    trackCheckoutStart({
      tier: "premium",
      interval: activeInterval,
      source: "premium_gate",
      feature,
      pathname,
    });
    setCheckoutLoading(true);
    setCheckoutError(null);
    try {
      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tier: "premium",
          interval: activeInterval,
          source: "premium_gate",
          feature,
          returnUrl: callbackUrl,
        }),
      });
      const data = (await response.json()) as { url?: string; error?: string; message?: string };
      if (response.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      setCheckoutError(checkoutProblem(response.status, data));
      setCheckoutLoading(false);
    } catch {
      setCheckoutError(checkoutProblem(0, {}));
      setCheckoutLoading(false);
    }
  };

  // Loading state
  if (authStatus === "loading" || isLoading) {
    if (variant === "card") {
      return (
        <div className="flex items-center justify-center py-12">
          <LoaderCircle className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      );
    }
    return <>{fallback ?? children}</>;
  }

  // Premium users see content normally
  if (session && isPremium) {
    return <>{children}</>;
  }

  // Someone who pays may be asking, so nothing is offered until the plan is known.
  if (session && failed) {
    return (
      <GateWrapper variant={variant} fallback={fallback}>
        <div role="alert" className="flex max-w-sm flex-col items-center gap-3 text-center">
          <p className="font-serif text-base font-semibold text-foreground">We could not check your plan</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Nothing about it has changed: this is our end. Try again in a minute.
          </p>
          <Button size="sm" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      </GateWrapper>
    );
  }

  // Not signed in — step 1 of funnel: free account sign-up / sign-in
  if (!session) {
    const priceSnippet = annualReady
      ? `from ${planAnnualPerMonth("premium")} billed yearly (save ${savingsPct}%)`
      : planPricePerMonth("premium");
    return (
      <GateWrapper variant={variant} fallback={fallback}>
        <div className="flex flex-col items-center gap-3 text-center max-w-sm">
          <div className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-card">
            <Lock className="h-4 w-4 text-primary" aria-hidden />
          </div>
          <div>
            <p className="font-serif text-base font-semibold text-foreground">
              Sign in for {feature}
            </p>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Create a free account for saved watchlists, custom dashboards and
              your weekly Portfolio Short Digest, or unlock {feature} with
              Premium ({priceSnippet}).
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button size="sm" asChild>
              <Link
                href={`/signup?callbackUrl=${encodeURIComponent(callbackUrl)}`}
                onClick={() => trackGateCtaClick(feature, "signin", "signup", pathname)}
              >
                Create Free Account
                <ArrowRight className="h-3.5 w-3.5 ml-1.5" aria-hidden />
              </Link>
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link
                href={`/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`}
                onClick={() => trackGateCtaClick(feature, "signin", "signin", pathname)}
              >
                Sign In
              </Link>
            </Button>
            <Button size="sm" variant="ghost" asChild>
              <Link
                href="/pricing"
                onClick={() => trackGateCtaClick(feature, "signin", "pricing", pathname)}
              >
                View Plans
              </Link>
            </Button>
          </div>
        </div>
      </GateWrapper>
    );
  }

  // Signed in but free tier — step 2 of funnel: direct Stripe checkout or /pricing
  return (
    <GateWrapper variant={variant} fallback={fallback}>
      <div className="flex flex-col items-center gap-3 text-center max-w-sm">
        <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/40 bg-primary/10">
          <Lock className="h-4 w-4 text-primary" aria-hidden />
        </div>
        <div>
          <p className="font-serif text-base font-semibold text-foreground">
            Upgrade to Premium
          </p>
          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
            {feature} {plural ? "are" : "is"} included on the Premium plan at{" "}
            <span className="font-mono font-semibold text-foreground">
              {activeInterval === "year"
                ? planAnnualPerMonth("premium")
                : planPricePerMonth("premium")}
            </span>{" "}
            {activeInterval === "year"
              ? `(${planAnnualPrice("premium")} billed yearly at checkout)`
              : "— cancel anytime."}
          </p>
        </div>
        {annualReady && (
          <div
            role="group"
            aria-label="Choose billing cadence"
            className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5 font-mono text-[11px]"
          >
            <button
              type="button"
              aria-pressed={activeInterval === "year"}
              onClick={() => setInterval("year")}
              className={cn(
                "rounded px-2.5 py-1 transition-colors",
                activeInterval === "year"
                  ? "bg-background font-semibold text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Annual · Save {savingsPct}%
            </button>
            <button
              type="button"
              aria-pressed={activeInterval === "month"}
              onClick={() => setInterval("month")}
              className={cn(
                "rounded px-2.5 py-1 transition-colors",
                activeInterval === "month"
                  ? "bg-background font-semibold text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Monthly
            </button>
          </div>
        )}
        {checkoutError && (
          <p className="font-mono text-[11px] text-[var(--semantic-red-text)]">
            {checkoutError}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            size="sm"
            disabled={checkoutLoading}
            onClick={() => void handleDirectCheckout()}
          >
            {checkoutLoading ? (
              <>
                <LoaderCircle className="h-3.5 w-3.5 mr-1.5 animate-spin" aria-hidden />
                Opening checkout…
              </>
            ) : (
              <>
                {activeInterval === "year"
                  ? `Upgrade Annual · ${planAnnualPerMonth("premium")}`
                  : `Upgrade · ${planPricePerMonth("premium")}`}
                <ArrowRight className="h-3.5 w-3.5 ml-1.5" aria-hidden />
              </>
            )}
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link
              href="/pricing"
              onClick={() => trackGateCtaClick(feature, "premium", "pricing", pathname)}
            >
              View Plans
            </Link>
          </Button>
        </div>
      </div>
    </GateWrapper>
  );
}

function GateWrapper({
  variant,
  fallback,
  children,
}: {
  variant: "overlay" | "card";
  fallback?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (variant === "card") {
    return (
      <div className="rounded-lg border border-border bg-card p-8 flex justify-center">
        {children}
      </div>
    );
  }

  return (
    <div className="relative">
      {/* Blurred background content */}
      <div className="pointer-events-none select-none blur-[6px] opacity-50" aria-hidden>
        {fallback}
      </div>
      {/* Overlay */}
      <div
        className={cn(
          "absolute inset-0 z-10 flex items-center justify-center",
          "bg-background/70 backdrop-blur-[2px] rounded-lg p-4",
        )}
      >
        {children}
      </div>
    </div>
  );
}
