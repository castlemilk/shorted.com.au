"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, LoaderCircle, Lock, X } from "lucide-react";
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
} from "~/@/lib/funnel/funnel-analytics";
import {
  METERED_FEATURES,
  type FeatureUsageState,
  type GateStage,
  type MeteredFeatureKey,
} from "~/@/lib/funnel/usage-meter";
import { cn } from "~/@/lib/utils";

interface FunnelGatePromptProps {
  feature: MeteredFeatureKey;
  gate: Exclude<GateStage, "none">;
  used: number;
  limit: number;
  onDismiss?: () => void;
  className?: string;
}

/**
 * Melbourne Terminal conversion prompt for the 3-stage PLG ladder:
 *   - `signin`: preserves current URL + query via `?callbackUrl=`
 *   - `premium`: offers 1-click Stripe Checkout + `/pricing` comparison link
 */
export function FunnelGatePrompt({
  feature,
  gate,
  used,
  limit,
  onDismiss,
  className,
}: FunnelGatePromptProps) {
  const pathname = usePathname();
  const pricingCtx = usePricingContext();
  const annualReady = pricingCtx.annualAvailable.premium;
  const [interval, setInterval] = useState<BillingInterval>("month");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  useEffect(() => {
    if (pricingCtx.loaded && pricingCtx.annualAvailable.premium) {
      setInterval("year");
    }
  }, [pricingCtx.loaded, pricingCtx.annualAvailable.premium]);

  const activeInterval: BillingInterval =
    annualReady && interval === "year" ? "year" : "month";
  const savingsPct = planAnnualSavingsPercent("premium");

  const cfg = METERED_FEATURES[feature];
  const qs = typeof window !== "undefined" ? window.location.search : "";
  const callbackUrl = qs ? `${pathname}${qs}` : pathname;
  const signinHref = `/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`;
  const signupHref = `/signup?callbackUrl=${encodeURIComponent(callbackUrl)}`;

  const handleDirectCheckout = async () => {
    trackGateCtaClick(feature, gate, "checkout", pathname);
    trackCheckoutStart({
      tier: "premium",
      interval: activeInterval,
      source: "funnel_gate",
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
          source: "funnel_gate",
          feature,
          returnUrl: callbackUrl,
        }),
      });
      const data = (await response.json()) as { url?: string; error?: string };
      if (response.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      setCheckoutError(data.error ?? "Unable to start checkout.");
      setCheckoutLoading(false);
    } catch {
      setCheckoutError("Unable to start checkout. Try the pricing page.");
      setCheckoutLoading(false);
    }
  };

  return (
    <div
      role="region"
      aria-live="polite"
      aria-label={`${cfg.label} limit reached`}
      className={cn(
        "rounded-lg border border-primary/40 bg-card p-4 shadow-sm",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            <span className="inline-flex items-center gap-1 text-primary font-semibold">
              <Lock className="h-3 w-3" aria-hidden />
              {gate === "signin" ? "Free account step" : "Premium plan"}
            </span>
            <span aria-hidden>·</span>
            <span className="tabular-nums">
              {used} of {limit} {cfg.unitPlural} used
            </span>
          </div>

          <h3 className="font-serif text-base font-semibold text-foreground">
            {gate === "signin"
              ? `Sign in to continue using ${cfg.label.toLowerCase()}`
              : `Upgrade to Premium for unlimited ${cfg.unitPlural}`}
          </h3>

          <p className="text-xs text-muted-foreground leading-relaxed max-w-xl">
            {gate === "signin" ? cfg.signinBenefit : cfg.premiumBenefit}
          </p>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss limit notice"
            className="rounded border border-border p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors shrink-0"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </div>

      {checkoutError && (
        <p className="mt-2 font-mono text-[11px] text-[var(--semantic-red-text)]">
          {checkoutError}
        </p>
      )}

      <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
        {gate === "signin" ? (
          <>
            <Link
              href={signinHref}
              prefetch={false}
              onClick={() => trackGateCtaClick(feature, gate, "signin", pathname)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Sign in free
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
            <Link
              href={signupHref}
              prefetch={false}
              onClick={() => trackGateCtaClick(feature, gate, "signup", pathname)}
              className="inline-flex h-8 items-center rounded-md border border-border bg-background px-3 font-mono text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              Create account
            </Link>
            <Link
              href="/pricing"
              prefetch={false}
              onClick={() => trackGateCtaClick(feature, gate, "pricing", pathname)}
              className="font-mono text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground ml-1"
            >
              Or Premium ({planPricePerMonth("premium")})
            </Link>
          </>
        ) : (
          <div className="flex flex-col gap-2.5 w-full">
            {annualReady && (
              <div
                role="group"
                aria-label="Choose billing cadence"
                className="inline-flex w-fit items-center rounded-md border border-border bg-muted/40 p-0.5 font-mono text-[11px]"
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
                  Annual · {planAnnualPerMonth("premium")} (Save {savingsPct}%)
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
                  Monthly · {planPricePerMonth("premium")}
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={checkoutLoading}
                onClick={() => void handleDirectCheckout()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 transition-colors"
              >
                {checkoutLoading ? (
                  <>
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    Opening checkout…
                  </>
                ) : (
                  <>
                    {activeInterval === "year"
                      ? `Upgrade Annual · ${planAnnualPerMonth("premium")}`
                      : `Upgrade to Premium · ${planPricePerMonth("premium")}`}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </>
                )}
              </button>
              <Link
                href="/pricing"
                prefetch={false}
                onClick={() => trackGateCtaClick(feature, gate, "pricing", pathname)}
                className="inline-flex h-8 items-center rounded-md border border-border bg-background px-3 font-mono text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                Compare plans
              </Link>
              {activeInterval === "year" && (
                <span className="font-mono text-[10px] text-muted-foreground">
                  {planAnnualPrice("premium")} AUD billed yearly at checkout
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Quiet monospace quota readout shown before the user hits a limit.
 * Hidden for Premium subscribers.
 */
export function UsageMeterPill({
  usage,
  className,
}: {
  usage: FeatureUsageState;
  className?: string;
}) {
  if (usage.isUnlimited || usage.tier === "premium") return null;
  const cfg = METERED_FEATURES[usage.feature];
  const low = usage.remaining <= 1;

  if (low && usage.tier === "free") {
    return (
      <Link
        href="/pricing"
        prefetch={false}
        className={cn(
          "inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] tabular-nums text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors uplift:border-warn/40 uplift:bg-warn/10 uplift:text-warn uplift:hover:bg-warn/20",
          className,
        )}
      >
        <span>
          {usage.remaining}/{usage.limit} {cfg.unitPlural} left
        </span>
        <span aria-hidden>·</span>
        <span className="underline underline-offset-2 font-semibold">Upgrade</span>
      </Link>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-2 py-0.5 font-mono text-[10px] tabular-nums",
        low
          ? "border-primary/40 bg-primary/10 text-primary font-semibold"
          : "border-border bg-muted/40 text-muted-foreground",
        className,
      )}
    >
      {usage.remaining > 0
        ? `${usage.remaining} of ${usage.limit} free ${cfg.unitPlural} left`
        : usage.tier === "anonymous"
          ? `0 free left · Sign in for ${Number.isFinite(cfg.freeLimit) ? `${cfg.freeLimit}/30d` : "unlimited"}`
          : `0 of ${usage.limit} left · Premium unlimited`}
    </span>
  );
}
