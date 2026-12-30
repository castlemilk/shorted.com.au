"use client";

import {
  PLANS,
  planAnnualMonthlyPrice,
  planAnnualPerMonth,
  planAnnualPrice,
  planAnnualSavingsAmount,
  planPrice,
  planPricePerMonth,
} from "~/@/config/pricing";
import { Button } from "~/@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import {
  Check,
  Sparkles,
  LoaderCircle,
  ExternalLink,
  Settings,
  CircleAlert,
  Copy,
  Globe,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { billingProblem } from "~/@/lib/billing-problem";
import { cn } from "~/@/lib/utils";
import { PRICING_COMPARISON, PRICING_QUESTIONS } from "./pricing-copy";
import { usePricing } from "./use-pricing";

export function PricingContent() {
  const {
    session,
    isPremium,
    planUnknown,
    readPlanAgain,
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
    promoCopied,
    promoFailed,
    handleUpgrade,
    handleManageSubscription,
    handleCopyPromo,
    freeFeatures,
    premiumFeatures,
    savingsPct,
    localMonthlyHint,
    signupCallback,
  } = usePricing();
  // Which of the two buttons the error answers. A checkout can also start itself after sign-up.
  const [asked, setAsked] = useState<"checkout" | "billing">("checkout");
  const openBilling = () => {
    setAsked("billing");
    void handleManageSubscription();
  };

  return (
    <div className="container max-w-4xl py-12 px-4">
      <div className="text-center mb-8">
        <h1 className="text-3xl font-bold tracking-tight">Pricing</h1>
        <p className="text-muted-foreground mt-2">
          Free to explore. {PLANS.premium.name} adds AI chat, unlimited exports
          and short-interest alerts by email.
        </p>

        {/* Annual / Monthly billing switcher (shown when annual Stripe price is configured) */}
        {annualReady && (
          <div className="mt-6 flex flex-col items-center gap-2">
            <div
              role="group"
              aria-label="Billing interval"
              className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-1"
            >
              <button
                type="button"
                aria-pressed={isAnnualSelected}
                onClick={() => chooseInterval("year")}
                className={cn(
                  "inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors",
                  isAnnualSelected
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>Annual</span>
                <span className="rounded-full bg-primary/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">
                  Save {savingsPct}%
                </span>
              </button>
              <button
                type="button"
                aria-pressed={!isAnnualSelected}
                onClick={() => chooseInterval("month")}
                className={cn(
                  "rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors",
                  !isAnnualSelected
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Monthly
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              {isAnnualSelected
                ? `3 months free compared to monthly — save ${planAnnualSavingsAmount("premium")}/year.`
                : `Switch to annual billing to save ${savingsPct}% (${planAnnualPerMonth("premium")}).`}
            </p>
          </div>
        )}
      </div>

      {/* Respectful regional PPP promo banner for emerging-market visitors */}
      {pricingCtx.pppOffer && !pppDismissed && !isPremium && (
        <div
          role="region"
          aria-label="Regional pricing offer"
          className="mb-6 max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-xs"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <Globe className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
            <p className="text-foreground leading-relaxed">
              Visiting from{" "}
              <span className="font-semibold">
                {pricingCtx.pppOffer.countryName}
              </span>
              ? We support regional purchasing-power pricing — enter code{" "}
              <code className="rounded bg-background border border-border px-1.5 py-0.5 font-mono font-semibold text-primary">
                {pricingCtx.pppOffer.promoCode}
              </code>{" "}
              at Stripe Checkout for{" "}
              <span className="font-semibold">
                {pricingCtx.pppOffer.discountPercent}% off
              </span>
              .
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                void handleCopyPromo(pricingCtx.pppOffer!.promoCode)
              }
              className="inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2.5 font-mono text-[11px] font-medium hover:bg-muted transition-colors"
            >
              {promoCopied ? (
                <>
                  <Check className="h-3 w-3 text-primary" aria-hidden />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden />
                  {promoFailed ? "Copy failed" : "Copy code"}
                </>
              )}
            </button>
            <button
              type="button"
              aria-label="Dismiss regional pricing banner"
              onClick={() => setPppDismissed(true)}
              className="rounded p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        </div>
      )}

      {checkoutCanceled && (
        <div
          role="status"
          className="mb-6 max-w-3xl mx-auto rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground text-center"
        >
          Checkout was canceled — no charge was made. Your free account remains
          active, and you can upgrade whenever you&apos;re ready.
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-6 max-w-3xl mx-auto">
        {/* Free Tier */}
        <Card className="relative flex flex-col">
          <CardHeader>
            <CardTitle className="text-lg">{PLANS.free.name}</CardTitle>
            <CardDescription>
              <span className="text-3xl font-bold text-foreground">
                {planPrice("free")}
              </span>
              <span className="text-muted-foreground"> / forever</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 flex-1 flex flex-col justify-between">
            <ul className="space-y-2.5 text-sm">
              {freeFeatures.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 text-lime-700 dark:text-lime-300 shrink-0" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>

            {!session ? (
              <Button variant="outline" className="w-full" asChild>
                <Link href="/signup" prefetch={false}>Get Started Free</Link>
              </Button>
            ) : (
              <Button variant="outline" className="w-full" disabled>
                {isPremium
                  ? "Included in your plan"
                  : isLoading || planUnknown
                    ? "Included in every plan"
                    : "Current Plan"}
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Premium Tier */}
        <Card
          className={cn(
            "relative overflow-hidden flex flex-col",
            "border-primary/40 shadow-lg shadow-primary/5",
          )}
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-primary via-primary/70 to-primary/40" />
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CardTitle className="text-lg">{PLANS.premium.name}</CardTitle>
                <span className="text-[10px] font-semibold uppercase tracking-wider bg-primary/10 text-primary px-2 py-0.5 rounded-full">
                  Popular
                </span>
              </div>
              {isAnnualSelected && (
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                  Save {savingsPct}%
                </span>
              )}
            </div>
            <div className="space-y-1 text-sm text-muted-foreground">
              <div className="flex items-baseline gap-2">
                {isAnnualSelected && (
                  <span className="text-lg font-medium text-muted-foreground line-through tabular-nums">
                    {planPrice("premium")}
                  </span>
                )}
                <span className="text-3xl font-bold text-foreground tabular-nums">
                  {isAnnualSelected
                    ? planAnnualMonthlyPrice("premium")
                    : planPrice("premium")}
                </span>
                <span className="text-muted-foreground">/ month</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {isAnnualSelected
                  ? `AUD ${planAnnualPrice("premium")} billed yearly at checkout`
                  : "Billed monthly in AUD"}
                {localMonthlyHint ? ` · approx. ${localMonthlyHint}/mo` : ""}
              </p>
              <p className="text-[11px] text-muted-foreground/90">
                Less than half a single ASX brokerage ticket per month.
              </p>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 flex-1 flex flex-col justify-between">
            <ul className="space-y-2.5 text-sm">
              {premiumFeatures.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 text-lime-700 dark:text-lime-300 shrink-0" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>

            <div className="space-y-2.5">
              {isLoading ? (
                <Button className="w-full" disabled>
                  <LoaderCircle className="h-4 w-4 animate-spin mr-2" />
                  Loading...
                </Button>
              ) : planUnknown ? (
                <div role="alert" className="space-y-2 text-center text-sm text-muted-foreground">
                  <p>We could not check your plan. Nothing about it has changed: this is our end.</p>
                  <Button variant="outline" className="w-full" onClick={readPlanAgain}>
                    Try again
                  </Button>
                </div>
              ) : isPremium ? (
                <div className="space-y-2">
                  <Button
                    variant="outline"
                    className="w-full text-primary border-primary/40"
                    disabled
                  >
                    <Check className="h-4 w-4 mr-2" />
                    You&apos;re on Premium
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full text-xs"
                    onClick={openBilling}
                    disabled={portalLoading}
                  >
                    {portalLoading ? (
                      <LoaderCircle className="h-3 w-3 animate-spin mr-1" />
                    ) : (
                      <Settings className="h-3 w-3 mr-1" />
                    )}
                    Manage Subscription
                  </Button>
                </div>
              ) : !session ? (
                <Button className="w-full" asChild>
                  <Link
                    href={`/signup?callbackUrl=${encodeURIComponent(signupCallback)}`}
                  >
                    <Sparkles className="h-4 w-4 mr-2" />
                    {isAnnualSelected
                      ? `Sign Up & Save ${savingsPct}%`
                      : "Sign Up & Upgrade"}
                  </Link>
                </Button>
              ) : (
                <Button
                  className="w-full"
                  onClick={() => {
                    setAsked("checkout");
                    void handleUpgrade("pricing");
                  }}
                  disabled={checkoutLoading}
                >
                  {checkoutLoading ? (
                    <LoaderCircle className="h-4 w-4 animate-spin mr-2" />
                  ) : (
                    <Sparkles className="h-4 w-4 mr-2" />
                  )}
                  {isAnnualSelected
                    ? `Upgrade Annual · ${planAnnualPerMonth("premium")}`
                    : `Upgrade to Premium · ${planPricePerMonth("premium")}`}
                  <ExternalLink className="h-3 w-3 ml-2" />
                </Button>
              )}

              {error && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-md">
                  <CircleAlert className="h-4 w-4 flex-shrink-0" />
                  <span>
                    {alreadySubscribed && asked === "checkout" ? error : billingProblem(error, asked)}
                  </span>
                </div>
              )}

              {error && alreadySubscribed && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-xs"
                  onClick={openBilling}
                  disabled={portalLoading}
                >
                  {portalLoading ? (
                    <LoaderCircle className="h-3 w-3 animate-spin mr-1" />
                  ) : (
                    <Settings className="h-3 w-3 mr-1" />
                  )}
                  Manage Subscription
                </Button>
              )}

              <p className="text-[10px] text-center text-muted-foreground">
                {isAnnualSelected
                  ? `${planAnnualPrice("premium")} AUD charged yearly at Stripe Checkout. Cancel anytime.`
                  : "Cancel anytime. Secure payment via Stripe."}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Feature comparison table */}
      <section
        aria-labelledby="pricing-comparison-heading"
        className="mt-14 max-w-3xl mx-auto"
      >
        <h2
          id="pricing-comparison-heading"
          className="text-lg font-semibold tracking-tight mb-4 text-center"
        >
          Compare Free and {PLANS.premium.name}
        </h2>
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="py-3 px-4 font-medium">Capability</th>
                <th className="py-3 px-4 font-medium">{PLANS.free.name}</th>
                <th className="py-3 px-4 font-medium text-primary">
                  {PLANS.premium.name}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-xs sm:text-sm">
              {PRICING_COMPARISON.map((row) => (
                <tr key={row.capability}>
                  <td className="py-3 px-4 font-medium">{row.capability}</td>
                  <td className="py-3 px-4 text-muted-foreground">{row.free}</td>
                  <td className="py-3 px-4 font-medium">{row.premium}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Billing & data FAQ */}
      <section
        aria-labelledby="pricing-faq-heading"
        className="mt-12 max-w-3xl mx-auto"
      >
        <h2
          id="pricing-faq-heading"
          className="text-lg font-semibold tracking-tight mb-4 text-center"
        >
          Billing &amp; data questions
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2 text-sm">
          {PRICING_QUESTIONS.map(({ question, answer }) => (
            <div
              key={question}
              className="rounded-lg border border-border bg-card p-4 space-y-1"
            >
              <dt className="font-medium">{question}</dt>
              <dd className="text-xs text-muted-foreground leading-relaxed">
                {answer}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/*
        API Access is bought on /docs/api, not here. It is named on this page
        because a rate-limited API caller is sent here, and Premium does not
        raise the API limits: without this line the page offered that caller
        nothing that would help.
      */}
      <p
        className="mt-8 text-center text-sm text-muted-foreground max-w-3xl mx-auto"
        data-testid="pricing-api-access-note"
      >
        Need higher API limits? {PLANS.apiAccess.name} is{" "}
        {planPricePerMonth("apiAccess")}
        {pricingCtx.annualAvailable.apiAccess
          ? ` (or ${planAnnualPerMonth("apiAccess")} billed yearly at ${planAnnualPrice("apiAccess")})`
          : ""}
        : {PLANS.apiAccess.features[0]}. It is a separate plan, sold on the{" "}
        <Link
          href="/docs/api#authentication"
          prefetch={false}
          className="text-primary underline underline-offset-4"
        >
          API docs page
        </Link>
        .
      </p>
    </div>
  );
}
