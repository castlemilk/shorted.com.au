"use client";

import { useState, type ReactNode } from "react";
import { usePricing } from "~/app/pricing/use-pricing";
import {
  PLANS,
  planAnnualMonthlyPrice,
  planAnnualPerMonth,
  planAnnualPrice,
  planAnnualSavingsAmount,
  planPrice,
  planPricePerMonth,
} from "~/@/config/pricing";
import { billingProblem } from "~/@/lib/billing-problem";
import { cx } from "../format";
import { Button, ButtonLink, Icon, TextLink } from "../primitives";
import { Spinner } from "./auth-parts";

const { free, premium, apiAccess } = PLANS;

/** The plans and how each is bought. The rules are in app/pricing/use-pricing.ts. */
export function PricingPlans() {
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
  const { pppOffer } = pricingCtx;
  // Which of the two buttons the error answers. A checkout can also start itself after sign-up.
  const [asked, setAsked] = useState<"checkout" | "billing">("checkout");

  const manage = (
    <Button size="sm" variant="ghost" icon="settings" className="sh-btn--full" onClick={() => {
      setAsked("billing");
      void handleManageSubscription();
    }} disabled={portalLoading}>
      Manage subscription
    </Button>
  );

  return (
    <div className="sh-plans-area">
      {checkoutCanceled && (
        <p className="sh-banner sh-plan-banner" role="status">
          <Icon name="info" size={18} />
          <span>
            Checkout was canceled — no charge was made. Your free account remains active, and you can
            upgrade whenever you&apos;re ready.
          </span>
        </p>
      )}

      {pppOffer && !pppDismissed && !isPremium && (
        <section className="sh-banner sh-plan-banner" aria-label="Regional pricing offer">
          <Icon name="map-pin" size={18} />
          <p>
            Visiting from <b>{pppOffer.countryName}</b>? We support regional purchasing-power pricing
            — enter code <code className="sh-plan-code">{pppOffer.promoCode}</code> at Stripe Checkout
            for <b>{pppOffer.discountPercent}% off</b>.
          </p>
          <span className="sh-plan-banner-actions">
            <Button
              size="sm"
              icon={promoCopied ? "check" : "copy"}
              onClick={() => void handleCopyPromo(pppOffer.promoCode)}
            >
              {promoCopied ? "Copied" : promoFailed ? "Copy failed" : "Copy code"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon="close"
              aria-label="Dismiss regional pricing banner"
              onClick={() => setPppDismissed(true)}
            />
          </span>
        </section>
      )}

      {/* The row keeps its place until the server says whether a yearly price is on sale. */}
      {(annualReady || !pricingCtx.loaded) && (
        <div className="sh-plan-billing">
          {annualReady && (
            <>
              <div className="sh-range sh-plan-range" role="group" aria-label="Billing interval">
                <button
                  type="button"
                  className={cx("sh-range-opt", isAnnualSelected && "is-active")}
                  aria-pressed={isAnnualSelected}
                  onClick={() => chooseInterval("year")}
                >
                  Annual <span className="sh-plan-save">Save {savingsPct}%</span>
                </button>
                <button
                  type="button"
                  className={cx("sh-range-opt", !isAnnualSelected && "is-active")}
                  aria-pressed={!isAnnualSelected}
                  onClick={() => chooseInterval("month")}
                >
                  Monthly
                </button>
              </div>
              <p>
                {isAnnualSelected
                  ? `3 months free compared to monthly — save ${planAnnualSavingsAmount("premium")}/year.`
                  : `Switch to annual billing to save ${savingsPct}% (${planAnnualPerMonth("premium")}).`}
              </p>
            </>
          )}
        </div>
      )}

      <div className="sh-plans">
        <Plan
          id="plan-free"
          name={free.name}
          tagline={free.tagline}
          price={planPrice("free")}
          per="/ forever"
          features={freeFeatures}
        >
          {!session ? (
            <ButtonLink href="/signup" size="lg" className="sh-btn--full">
              Get started free
            </ButtonLink>
          ) : (
            <Button size="lg" className="sh-btn--full" disabled>
              {isPremium
                ? `Included in ${premium.name}`
                : isLoading || planUnknown
                  ? "Included in every plan"
                  : "Current plan"}
            </Button>
          )}
        </Plan>

        <Plan
          id="plan-premium"
          name={premium.name}
          tagline={premium.tagline}
          badge="Popular"
          main
          was={isAnnualSelected ? planPrice("premium") : undefined}
          price={isAnnualSelected ? planAnnualMonthlyPrice("premium") : planPrice("premium")}
          per="/ month"
          note={
            <>
              {isAnnualSelected
                ? `AUD ${planAnnualPrice("premium")} billed yearly at checkout`
                : "Billed monthly in AUD"}
              {localMonthlyHint ? ` · approx. ${localMonthlyHint}/mo` : ""}
              <br />
              Less than half a single ASX brokerage ticket per month.
            </>
          }
          features={premiumFeatures}
        >
          {isLoading ? (
            <Button variant="primary" size="lg" className="sh-btn--full sh-btn--mark" disabled>
              <Spinner />
              Loading...
            </Button>
          ) : planUnknown ? (
            <>
              <p className="sh-form-error" role="alert">
                <Icon name="info" size={18} />
                <span>We could not check your plan. Nothing about it has changed: this is our end.</span>
              </p>
              <Button size="lg" className="sh-btn--full" onClick={readPlanAgain}>
                Try again
              </Button>
            </>
          ) : isPremium ? (
            <>
              <Button size="lg" icon="check" className="sh-btn--full" disabled>
                You&apos;re on {premium.name}
              </Button>
              {manage}
            </>
          ) : !session ? (
            <ButtonLink
              href={`/signup?callbackUrl=${encodeURIComponent(signupCallback)}`}
              variant="primary"
              size="lg"
              className="sh-btn--full"
            >
              {isAnnualSelected ? `Sign up and save ${savingsPct}%` : "Sign up and upgrade"}
            </ButtonLink>
          ) : (
            <Button
              variant="primary"
              size="lg"
              className="sh-btn--full sh-btn--mark"
              onClick={() => {
                setAsked("checkout");
                void handleUpgrade("pricing");
              }}
              disabled={checkoutLoading}
            >
              {checkoutLoading && <Spinner />}
              {isAnnualSelected
                ? `Upgrade annual · ${planAnnualPerMonth("premium")}`
                : `Upgrade to Premium · ${planPricePerMonth("premium")}`}
              <Icon name="external" size={16} />
            </Button>
          )}
          {error && (
            <p className="sh-form-error" role="alert">
              <Icon name="info" size={18} />
              {/* A refused checkout comes with a sentence written for the customer. */}
              <span>
                {alreadySubscribed && asked === "checkout" ? error : billingProblem(error, asked)}
              </span>
            </p>
          )}
          {error && alreadySubscribed && manage}
          <p className="sh-plan-fine">
            {isAnnualSelected
              ? `${planAnnualPrice("premium")} AUD charged yearly at Stripe Checkout. Cancel anytime.`
              : "Cancel anytime. Secure payment via Stripe."}
          </p>
        </Plan>

        {/* Sold on the API docs page. It is here because a caller at the API's limits is sent to
            this page, and Premium does not raise them. */}
        <Plan
          id="plan-api"
          name={apiAccess.name}
          tagline="Need higher API limits?"
          price={planPrice("apiAccess")}
          per="/ month"
          note={
            pricingCtx.annualAvailable.apiAccess
              ? `or ${planAnnualPerMonth("apiAccess")} billed yearly at ${planAnnualPrice("apiAccess")}`
              : undefined
          }
          features={apiAccess.features}
        >
          <ButtonLink href="/docs/api#authentication" size="lg" className="sh-btn--full">
            Open the API docs
          </ButtonLink>
          <p className="sh-plan-fine" data-testid="pricing-api-access-note">
            It is a separate plan, sold on the{" "}
            <TextLink href="/docs/api#authentication">API docs page</TextLink>.
          </p>
        </Plan>
      </div>
    </div>
  );
}

function Plan({
  id,
  name,
  tagline,
  badge,
  main,
  was,
  price,
  per,
  note,
  features,
  children,
}: {
  id: string;
  name: string;
  tagline: string;
  badge?: string;
  main?: boolean;
  /** The monthly price a yearly one is set against. */
  was?: string;
  price: string;
  per: string;
  note?: ReactNode;
  features: readonly string[];
  /** How it is bought. */
  children: ReactNode;
}) {
  return (
    <section className={cx("sh-card sh-plan", main && "sh-plan--main")} aria-labelledby={id}>
      <div className="sh-plan-head">
        <div className="sh-plan-name">
          <h2 id={id}>{name}</h2>
          {badge && <span className="sh-badge sh-badge--neutral">{badge}</span>}
        </div>
        <p className="sh-plan-tag">{tagline}</p>
        <p className="sh-plan-price">
          {was && <s className="sh-num">{was}</s>}
          <b className="sh-num">{price}</b>
          <span>{per}</span>
        </p>
        {note && <p className="sh-plan-note">{note}</p>}
      </div>
      <div className="sh-plan-buy">{children}</div>
      <ul className="sh-plan-list">
        {features.map((feature) => (
          <li key={feature}>
            <Icon name="check" size={18} />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
