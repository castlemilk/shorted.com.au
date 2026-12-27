import { Suspense } from "react";
import "~/styles/uplift/accounts.css";
import { PurchaseTracker } from "~/app/subscribe/success/purchase-tracker";
import {
  heading,
  pickParam,
  planLines,
  readSignedIn,
  readSubscription,
  safeReturnHref,
} from "~/app/subscribe/success/success-content";
import { resolveSuccessPlan } from "~/app/subscribe/success/success-plan";
import { unverifiedEmail } from "~/app/subscribe/success/unverified-email";
import { Bought, VerifyEmail } from "~/@/components/uplift/accounts/bought";

/**
 * `/subscribe/success` in the uplift: where Stripe Checkout returns a customer who paid. Which
 * plan it describes, and why, is in app/subscribe/success.
 */

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function SubscribeSuccessPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <Suspense
        fallback={
          <p className="sh-card sh-bought" role="status">
            Loading...
          </p>
        }
      >
        <Success searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Success({ searchParams }: { searchParams: SearchParams }) {
  const [params, subscription, signedIn] = await Promise.all([
    searchParams,
    readSubscription(),
    readSignedIn(),
  ]);
  const success = resolveSuccessPlan(subscription, params.tier);
  const returned = success?.plan ?? null;
  // What the page says. The tracker below keeps the plan the checkout returned with.
  const plan = signedIn ? returned : null;
  const confirmed = Boolean(success?.confirmed);
  const interval = pickParam(params.interval) === "year" ? "year" : "month";
  // Alert emails are a Premium feature, so only Premium is asked to verify.
  const email = plan === "premium" ? await unverifiedEmail() : null;

  return (
    <>
      {returned && (
        <PurchaseTracker
          plan={returned}
          interval={interval}
          confirmed={confirmed}
          sessionId={pickParam(params.session_id)}
        />
      )}
      <Bought
        {...heading(success, signedIn)}
        signedIn={signedIn}
        plan={plan}
        confirmed={confirmed}
        features={plan ? planLines(plan) : []}
        interval={interval}
        returnHref={safeReturnHref(pickParam(params.returnUrl))}
      >
        {email !== null && <VerifyEmail email={email} />}
      </Bought>
    </>
  );
}
