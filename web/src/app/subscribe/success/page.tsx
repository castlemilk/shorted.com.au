import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import Image from "next/image";
import { Button } from "~/@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/@/components/ui/card";
import { PLANS } from "~/@/config/pricing";
import { VerifyEmailNotice } from "./verify-email-notice";
import { PurchaseTracker } from "./purchase-tracker";
import {
  heading,
  pickParam,
  planLines,
  readSignedIn,
  readSubscription,
  safeReturnHref,
} from "./success-content";
import { resolveSuccessPlan, SIGN_IN_FOR_PLAN, type PaidPlanKey } from "./success-plan";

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

function PlanActions({ plan, signedIn }: { plan: PaidPlanKey | null; signedIn: boolean }) {
  if (!signedIn) {
    return (
      <Button asChild className="w-full">
        <Link href={SIGN_IN_FOR_PLAN} prefetch={false}>Sign in</Link>
      </Button>
    );
  }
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

async function SuccessContent({ searchParams }: { searchParams: SearchParams }) {
  const [params, subscription, signedIn] = await Promise.all([
    searchParams,
    readSubscription(),
    readSignedIn(),
  ]);
  const success = resolveSuccessPlan(subscription, params.tier);
  const returned = success?.plan ?? null;
  // What the page says. The tracker below keeps the plan the checkout returned with.
  const plan = signedIn ? returned : null;
  const sessionId = pickParam(params.session_id);
  const billingInterval =
    pickParam(params.interval) === "year" ? "year" : "month";
  const returnHref = safeReturnHref(pickParam(params.returnUrl));
  const { title, description } = heading(success, signedIn);

  return (
    <div className="container max-w-2xl py-20">
      {returned && (
        <PurchaseTracker
          plan={returned}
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
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-lime-700 dark:text-lime-300" />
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
            <PlanActions plan={plan} signedIn={signedIn} />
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
