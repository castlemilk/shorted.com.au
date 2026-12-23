import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import Image from "next/image";
import { Button } from "~/@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/@/components/ui/card";
import { PLANS } from "~/@/config/pricing";
import { getSubscriptionStatus } from "~/app/actions/subscription";
import { VerifyEmailNotice } from "./verify-email-notice";
import { PurchaseTracker } from "./purchase-tracker";
import { resolveSuccessPlan, type PaidPlanKey, type SuccessPlan } from "./success-plan";

/**
 * Where Stripe Checkout returns a customer who paid.
 *
 * The page describes the plan that was BOUGHT, from that plan's own list in
 * config/pricing. It once greeted every customer with "Welcome to Premium!"
 * and a fixed Premium list, so an API Access customer was told they had AI
 * chat and alerts.
 *
 * The plan comes from the account's subscription when the server can read one,
 * and otherwise from the `tier` the checkout put in the return address (see
 * success-plan.ts). The address chooses which list is shown and nothing else.
 */

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Lines that say what the plan adds. "Everything in Free" is not one. */
function planLines(plan: PaidPlanKey): readonly string[] {
  return PLANS[plan].features.filter((line) => line !== "Everything in Free");
}

/** The account's subscription, or null when it cannot be read. Never throws. */
async function readSubscription() {
  try {
    const subscription = await getSubscriptionStatus();
    return subscription.lookupFailed ? null : subscription;
  } catch {
    return null;
  }
}

function heading(success: SuccessPlan | null): { title: string; description: string } {
  if (!success) {
    return {
      title: "Checkout complete",
      description:
        "Your plan switches on when Stripe confirms the payment. Reload this page to see it.",
    };
  }
  const name = PLANS[success.plan].name;
  if (success.confirmed) {
    return {
      title: `${name} is active`,
      description: `Your Shorted ${name} subscription is active.`,
    };
  }
  return {
    title: `Thanks for subscribing to ${name}`,
    description: `Stripe is confirming your payment. ${name} switches on when it does. Reload this page if a feature still asks you to upgrade.`,
  };
}

function PlanActions({ plan }: { plan: PaidPlanKey | null }) {
  if (plan === "premium") {
    return (
      <>
        <Button asChild className="w-full">
          <Link href="/alerts" prefetch={false} className="flex items-center justify-center gap-2">
            Set up an alert
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link href="/chat" prefetch={false}>Open AI chat</Link>
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link href="/docs/api#authentication" prefetch={false}>Create an API token</Link>
        </Button>
      </>
    );
  }
  if (plan === "apiAccess") {
    return (
      <Button asChild className="w-full">
        <Link
          href="/docs/api#authentication"
          prefetch={false}
          className="flex items-center justify-center gap-2"
        >
          <Image src="/assets/api-access-small.png" alt="" width={16} height={16} className="h-4 w-4" />
          Create your API token
          <ArrowRight className="h-4 w-4" />
        </Link>
      </Button>
    );
  }
  return (
    <Button asChild className="w-full">
      <Link href="/pricing" prefetch={false}>See your plan</Link>
    </Button>
  );
}

function pickParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function safeReturnHref(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.length > 240 ||
    /[\r\n\\]/.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

async function SuccessContent({ searchParams }: { searchParams: SearchParams }) {
  const [params, subscription] = await Promise.all([searchParams, readSubscription()]);
  const success = resolveSuccessPlan(subscription, params.tier);
  const plan = success?.plan ?? null;
  const sessionId = pickParam(params.session_id);
  const billingInterval =
    pickParam(params.interval) === "year" ? "year" : "month";
  const returnHref = safeReturnHref(pickParam(params.returnUrl));
  const { title, description } = heading(success);

  return (
    <div className="container max-w-2xl py-20">
      {plan && (
        <PurchaseTracker
          plan={plan}
          interval={billingInterval}
          confirmed={Boolean(success?.confirmed)}
          sessionId={sessionId}
        />
      )}
      <Card className="border-primary/30">
        <CardHeader className="text-center pb-2">
          <div className="mx-auto mb-4">
            <Image src="/assets/premium-icon-small.png" alt="" width={64} height={64} className="h-16 w-16" />
          </div>
          <CardTitle className="text-2xl">{title}</CardTitle>
          <CardDescription className="text-base">{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {plan && (
            <div className="rounded-lg bg-muted p-4 space-y-3" data-testid="success-plan-features">
              <h2 className="font-semibold">What {PLANS[plan].name} includes</h2>
              <ul className="text-sm text-muted-foreground space-y-2">
                {planLines(plan).map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-lime-700 dark:text-lime-300 uplift:text-gain" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Alert emails are a Premium feature, so only Premium is asked to verify. */}
          {plan === "premium" && <VerifyEmailNotice />}

          <div className="flex flex-col gap-3">
            {returnHref && (
              <Button asChild className="w-full">
                <Link href={returnHref} prefetch={false} className="flex items-center justify-center gap-2">
                  Continue where you left off
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            )}
            <PlanActions plan={plan} />
            <Button asChild variant="outline" className="w-full">
              <Link href="/" prefetch={false}>Return to Home</Link>
            </Button>
          </div>

          {plan && (
            <p className="text-xs text-center text-muted-foreground">
              Your subscription renews each{" "}
              {billingInterval === "year" ? "year" : "month"} until you cancel.
              You can{" "}
              {/* A route handler that redirects to Stripe, so a plain anchor. */}
              <a href="/billing/portal" className="underline underline-offset-4">
                manage or cancel it
              </a>{" "}
              at any time.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function SubscribeSuccessPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={
      <div className="container max-w-2xl py-20 flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Loading...</div>
      </div>
    }>
      <SuccessContent searchParams={searchParams} />
    </Suspense>
  );
}
