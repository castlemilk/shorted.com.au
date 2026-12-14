"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useSubscription } from "~/@/hooks/use-subscription";
import { PLANS, planPrice, planPricePerMonth } from "~/@/config/pricing";
import {
  trackCheckoutStart,
  trackPricingView,
} from "~/@/lib/funnel/funnel-analytics";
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
} from "lucide-react";
import Link from "next/link";
import { cn } from "~/@/lib/utils";

export function PricingContent() {
  const { data: session, status: authStatus } = useSession();
  const { isPremium, isLoading: subLoading } = useSubscription();
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when Checkout refuses because a live subscription already exists. The
  // fix is the billing portal, not another checkout.
  const [alreadySubscribed, setAlreadySubscribed] = useState(false);
  const [checkoutCanceled, setCheckoutCanceled] = useState(false);
  const [autoCheckoutRequested, setAutoCheckoutRequested] = useState(false);
  const autoCheckoutTriggeredRef = useRef(false);

  const isLoading = authStatus === "loading" || subLoading;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const canceled = params.get("canceled") === "true";
    const wantCheckout = params.get("checkout") === "1";
    setCheckoutCanceled(canceled);
    setAutoCheckoutRequested(wantCheckout);
    trackPricingView(canceled);
  }, []);

  const handleUpgrade = useCallback(async (source = "pricing") => {
    trackCheckoutStart({ tier: "premium", source, pathname: "/pricing" });
    setCheckoutLoading(true);
    setError(null);
    setAlreadySubscribed(false);

    try {
      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier: "premium", source, returnUrl: "/pricing" }),
      });

      const data = (await response.json()) as {
        url?: string;
        error?: string;
        message?: string;
      };

      if (response.status === 409) {
        setAlreadySubscribed(true);
        throw new Error(data.message ?? "Checkout is not available. Contact support.");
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
  }, []);

  // Returning from `/signup?callbackUrl=/pricing?checkout=1` auto-resumes Stripe Checkout once.
  useEffect(() => {
    if (
      !autoCheckoutRequested ||
      autoCheckoutTriggeredRef.current ||
      isLoading ||
      !session ||
      isPremium
    ) {
      return;
    }
    autoCheckoutTriggeredRef.current = true;
    void handleUpgrade("pricing_post_signup");
  }, [autoCheckoutRequested, isLoading, session, isPremium, handleUpgrade]);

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

  const freeFeatures = PLANS.free.features;
  const premiumFeatures = PLANS.premium.features;

  return (
    <div className="container max-w-4xl py-12 px-4">
      <div className="text-center mb-10">
        <h1 className="text-3xl font-bold tracking-tight">
          Pricing
        </h1>
        <p className="text-muted-foreground mt-2">
          Free to explore. {PLANS.premium.name} adds AI chat and
          short-interest alerts by email.
        </p>
      </div>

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
        <Card className="relative">
          <CardHeader>
            <CardTitle className="text-lg">{PLANS.free.name}</CardTitle>
            <CardDescription>
              <span className="text-3xl font-bold text-foreground">{planPrice("free")}</span>
              <span className="text-muted-foreground"> / forever</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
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
                <Link href="/signup">Get Started Free</Link>
              </Button>
            ) : (
              <Button variant="outline" className="w-full" disabled>
                Current Plan
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Premium Tier */}
        <Card
          className={cn(
            "relative overflow-hidden",
            "border-primary/40 shadow-lg shadow-primary/5"
          )}
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-primary via-primary/70 to-primary/40" />
          <CardHeader>
            <div className="flex items-center gap-2">
              <CardTitle className="text-lg">{PLANS.premium.name}</CardTitle>
              <span className="text-[10px] font-semibold uppercase tracking-wider bg-primary/10 text-primary px-2 py-0.5 rounded-full">
                Popular
              </span>
            </div>
            <CardDescription>
              <span className="text-3xl font-bold text-foreground">{planPrice("premium")}</span>
              <span className="text-muted-foreground"> / month</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-2.5 text-sm">
              {premiumFeatures.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 text-lime-700 dark:text-lime-300 shrink-0" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>

            {isLoading ? (
              <Button className="w-full" disabled>
                <LoaderCircle className="h-4 w-4 animate-spin mr-2" />
                Loading...
              </Button>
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
                  onClick={handleManageSubscription}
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
                <Link href="/signup?callbackUrl=%2Fpricing%3Fcheckout%3D1">
                  <Sparkles className="h-4 w-4 mr-2" />
                  Sign Up & Upgrade
                </Link>
              </Button>
            ) : (
              <Button
                className="w-full"
                onClick={() => void handleUpgrade("pricing")}
                disabled={checkoutLoading}
              >
                {checkoutLoading ? (
                  <LoaderCircle className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <Sparkles className="h-4 w-4 mr-2" />
                )}
                Upgrade to Premium
                <ExternalLink className="h-3 w-3 ml-2" />
              </Button>
            )}

            {error && (
              <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-md">
                <CircleAlert className="h-4 w-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {error && alreadySubscribed && (
              <Button
                variant="outline"
                size="sm"
                className="w-full text-xs"
                onClick={handleManageSubscription}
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
              Cancel anytime. Secure payment via Stripe.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Feature comparison table */}
      <section aria-labelledby="pricing-comparison-heading" className="mt-14 max-w-3xl mx-auto">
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
                <th className="py-3 px-4 font-medium text-primary">{PLANS.premium.name}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-xs sm:text-sm">
              <tr>
                <td className="py-3 px-4 font-medium">ASIC short positions (2010–present)</td>
                <td className="py-3 px-4 text-muted-foreground">Full history</td>
                <td className="py-3 px-4 font-medium">Full history</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium">Short-squeeze calculators &amp; backtester</td>
                <td className="py-3 px-4 text-muted-foreground">Included</td>
                <td className="py-3 px-4 font-medium">Included</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium">CSV, JSON &amp; Markdown exports</td>
                <td className="py-3 px-4 text-muted-foreground">Up to 5 / 30 days (signed in)</td>
                <td className="py-3 px-4 font-medium">Unlimited</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium">Email short-interest alerts</td>
                <td className="py-3 px-4 text-muted-foreground">Weekly digest only</td>
                <td className="py-3 px-4 font-medium">Up to 50 active monitors (daily or weekly)</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium">AI research chat</td>
                <td className="py-3 px-4 text-muted-foreground">Not included</td>
                <td className="py-3 px-4 font-medium">40 / 24h · 600 / 30d</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium">Signed-in browse rate limit</td>
                <td className="py-3 px-4 text-muted-foreground">120 req/min · 10,000/mo</td>
                <td className="py-3 px-4 font-medium">No limit</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium">MCP alerts &amp; API tokens</td>
                <td className="py-3 px-4 text-muted-foreground">Read-only MCP</td>
                <td className="py-3 px-4 font-medium">Alerts via MCP + API tokens</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Billing & data FAQ */}
      <section aria-labelledby="pricing-faq-heading" className="mt-12 max-w-3xl mx-auto">
        <h2
          id="pricing-faq-heading"
          className="text-lg font-semibold tracking-tight mb-4 text-center"
        >
          Billing &amp; data questions
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2 text-sm">
          <div className="rounded-lg border border-border bg-card p-4 space-y-1">
            <dt className="font-medium">Can I cancel anytime?</dt>
            <dd className="text-xs text-muted-foreground leading-relaxed">
              Yes. Cancel in two clicks from the Stripe billing portal and keep
              access until the end of your paid billing period.
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-card p-4 space-y-1">
            <dt className="font-medium">How fresh is the ASIC short data?</dt>
            <dd className="text-xs text-muted-foreground leading-relaxed">
              ASIC publishes daily aggregated short positions with a mandatory
              T+4 trading day delay. Shorted syncs each release automatically.
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-card p-4 space-y-1">
            <dt className="font-medium">Do promo codes work at checkout?</dt>
            <dd className="text-xs text-muted-foreground leading-relaxed">
              Yes. Enter any valid promotion code on the Stripe Checkout screen
              before confirming payment.
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-card p-4 space-y-1">
            <dt className="font-medium">What is the difference from API Access?</dt>
            <dd className="text-xs text-muted-foreground leading-relaxed">
              {PLANS.premium.name} covers web alerts, AI chat and unlimited
              exports. {PLANS.apiAccess.name} raises programmatic API quotas for
              scripts and quant pipelines.
            </dd>
          </div>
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
        {planPricePerMonth("apiAccess")}: {PLANS.apiAccess.features[0]}. It is
        a separate plan, sold on the{" "}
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
