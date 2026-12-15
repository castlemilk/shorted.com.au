import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "~/lib/stripe";
import { auth } from "~/server/auth";
import { rateLimit } from "~/@/lib/rate-limit";
import { recordProductEvent } from "~/@/lib/product-events";
import { scheduleServerFunnelEvent } from "~/server/funnel-events";
import { routeGroupFromPath } from "~/@/lib/analytics-events";
import {
  normalizeBillingInterval,
  resolveCheckoutPriceId,
  validateCheckoutPriceForTier,
} from "~/lib/stripe-plans";
import {
  isLiveStripeStatus,
  listCustomerSubscriptions,
  pickBestSubscription,
} from "~/lib/billing-sync";
import { getSubscriptionStatus } from "~/app/actions/subscription";

/**
 * Who a checkout may act for. The only Stripe customer this route ever opens a portal
 * for, or reuses for a new session, is the one on the caller's OWN mirror row, which
 * is keyed by their user id. A customer found by the session email is never used.
 *
 * The session email comes from the sign-in and may be unverified, so an email match
 * proves nothing about who owns that Stripe customer. Acting on one would hand a
 * stranger the billing portal of a paying customer (a portal session can cancel,
 * re-card or read invoices). So an email match can only refuse, never grant.
 */

/** The message a customer sees when they already pay and we cannot change it here. */
const CHECKOUT_REFUSED_MESSAGE =
  "Sign in with the account you subscribed with, or contact support.";
/**
 * The one code for a refused checkout. It does NOT say that a subscription exists:
 * the session email may be unverified, so anyone could otherwise ask which emails pay.
 */
const CHECKOUT_REFUSED_CODE = "checkout_refused";

/**
 * Sends a customer who already pays to a billing-portal session for their own
 * customer, the same customer /api/stripe/portal uses.
 *
 * It first tries a subscription-update flow for the live subscription, which lets
 * the plan change in Stripe's UI. Stripe can refuse that flow for a past_due or
 * unpaid subscription. So a refusal falls back to a plain portal session, where the
 * customer can at least update the card. Only if that also fails does the customer
 * get the contact-support 409.
 */
async function planSwitchResponse({
  customerId,
  subscriptionId,
  tier,
}: {
  customerId: string;
  subscriptionId: string;
  tier: string;
}): Promise<NextResponse> {
  const baseUrl = process.env.NEXTAUTH_URL ?? "https://shorted.com.au";
  const returnUrl = `${baseUrl}/pricing`;

  try {
    const portal = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl,
      flow_data: {
        type: "subscription_update",
        subscription_update: { subscription: subscriptionId },
      },
    });
    recordProductEvent({
      feature: "payment",
      action: "checkout_create",
      status: "success",
      properties: { tier, outcome: "portal_plan_switch" },
    });
    return NextResponse.json({ url: portal.url, outcome: "portal_plan_switch" });
  } catch (error) {
    console.warn(
      `[checkout] plan-switch portal refused (${error instanceof Error ? error.name : "unknown"}); falling back to a card-update portal`,
    );
  }

  try {
    const portal = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl,
    });
    recordProductEvent({
      feature: "payment",
      action: "checkout_create",
      status: "success",
      properties: { tier, outcome: "portal_card_update" },
    });
    return NextResponse.json({ url: portal.url, outcome: "portal_card_update" });
  } catch (error) {
    console.error("Stripe portal session failed:", error);
    recordProductEvent({
      feature: "payment",
      action: "checkout_create",
      status: "error",
      properties: { tier, error_type: CHECKOUT_REFUSED_CODE },
    });
    return NextResponse.json(
      { error: CHECKOUT_REFUSED_CODE, message: CHECKOUT_REFUSED_MESSAGE },
      { status: 409 }
    );
  }
}

/** The subscription a portal should act on: the customer's best live one, if any. */
async function bestLiveSubscription(customerId: string): Promise<Stripe.Subscription | undefined> {
  const live = (await listCustomerSubscriptions(customerId)).filter((subscription) =>
    isLiveStripeStatus(subscription.status),
  );
  return pickBestSubscription(live);
}

/**
 * How long a Checkout Session stays payable. Stripe requires at least 30
 * minutes, measured when the request arrives, so an exact 30 would be refused
 * by any request that takes time to reach Stripe. The margin keeps the floor
 * honest. Shorter sessions shrink the window in which a second checkout can be
 * paid for.
 */
const CHECKOUT_SESSION_LIFETIME_SECONDS = 31 * 60;

function sanitizeAttributionTag(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, "_")
    .slice(0, 48);
  return cleaned || fallback;
}

/**
 * Only allow same-origin relative return paths (no protocol, no `//`, no CR/LF).
 * Falls back to `/pricing`.
 */
function sanitizeReturnUrl(value: unknown): string {
  if (typeof value !== "string") return "/pricing";
  const trimmed = value.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.length > 240 ||
    /[\r\n\\]/.test(trimmed)
  ) {
    return "/pricing";
  }
  return trimmed;
}

function appendCanceledParam(path: string): string {
  const [pathname, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.set("canceled", "true");
  params.delete("checkout");
  return `${pathname}?${params.toString()}`;
}

export async function POST(request: NextRequest) {
  const started = Date.now();
  let tier = "premium";

  try {
    const session = await auth();

    if (!session?.user?.email) {
      recordProductEvent({
        feature: "payment",
        action: "checkout_create",
        status: "unauthenticated",
      });
      return NextResponse.json(
        { error: "You must be signed in to subscribe" },
        { status: 401 }
      );
    }

    // Look up the price ID server-side; price IDs are never trusted from clients.
    const body = (await request.json().catch(() => ({}))) as {
      tier?: unknown;
      interval?: unknown;
      source?: unknown;
      feature?: unknown;
      returnUrl?: unknown;
    };
    const billingInterval = normalizeBillingInterval(body.interval) ?? "month";
    const priceResolution = resolveCheckoutPriceId(
      body.tier,
      process.env,
      body.interval,
    );
    tier = priceResolution.tier;
    const checkoutSource = sanitizeAttributionTag(body.source, "pricing");
    const checkoutFeature = sanitizeAttributionTag(body.feature, "general");
    const safeReturnUrl = sanitizeReturnUrl(body.returnUrl);
    const checkoutRouteGroup = routeGroupFromPath(safeReturnUrl);

    recordProductEvent({
      feature: "payment",
      action: "checkout_create",
      status: "attempt",
      properties: {
        tier,
        source: checkoutSource,
        gate_feature: checkoutFeature,
        route_group: checkoutRouteGroup,
      },
    });

    const rateLimitResult = await rateLimit(request, {
      anonymousLimit: 2,
      authenticatedLimit: 12,
      windowSeconds: 60,
    });
    if (!rateLimitResult.success) {
      recordProductEvent({
        feature: "payment",
        action: "checkout_create",
        status: "rate_limited",
        properties: {
          tier,
          limit_kind: "per_minute",
          route_group: "/api/stripe/*",
        },
      });
      return rateLimitResult.response;
    }

    if (!priceResolution.ok) {
      recordProductEvent({
        feature: "payment",
        action: "checkout_create",
        status: "error",
        properties: { tier, error_type: priceResolution.errorType },
      });
      return NextResponse.json(
        { error: priceResolution.message },
        { status: priceResolution.status }
      );
    }

    const { priceId } = priceResolution;
    const stripePrice = await stripe.prices.retrieve(priceId);
    const priceValidation = validateCheckoutPriceForTier(
      priceResolution.tier,
      stripePrice,
      billingInterval
    );
    if (!priceValidation.ok) {
      recordProductEvent({
        feature: "payment",
        action: "checkout_create",
        status: "error",
        properties: { tier, error_type: priceValidation.errorType },
      });
      return NextResponse.json(
        {
          error:
            "Payment pricing is misconfigured. Please contact support before subscribing.",
        },
        { status: 500 }
      );
    }

    // The caller's own customer, from their mirror row. Without it we cannot tell a
    // first purchase from a second one, so refuse for now rather than risk a second
    // charge. The customer is told to try again.
    const mirror = await getSubscriptionStatus();
    if (mirror.lookupFailed) {
      recordProductEvent({
        feature: "payment",
        action: "checkout_create",
        status: "error",
        properties: { tier, error_type: "subscription_lookup_failed" },
      });
      return NextResponse.json(
        {
          error: "subscription_lookup_failed",
          message: "We couldn't confirm your subscription just now. Try again in a moment.",
        },
        { status: 503 }
      );
    }
    const ownCustomerId = mirror.stripeCustomerId ?? null;

    if (ownCustomerId) {
      const current = await bestLiveSubscription(ownCustomerId);
      if (current) {
        return planSwitchResponse({
          customerId: ownCustomerId,
          subscriptionId: current.id,
          tier,
        });
      }
    }

    // A Stripe customer found by the session email may already pay. The caller does
    // not own it (the email is unverified), so it is never opened or reused. It can
    // only refuse: a live subscription there sends the caller to support.
    const emailMatches = await stripe.customers.list({
      email: session.user.email,
      limit: 10,
    });
    for (const emailCustomer of emailMatches.data) {
      if (emailCustomer.id === ownCustomerId) continue;
      const live = await bestLiveSubscription(emailCustomer.id);
      if (live) {
        recordProductEvent({
          feature: "payment",
          action: "checkout_create",
          status: "error",
          properties: { tier, error_type: CHECKOUT_REFUSED_CODE },
        });
        return NextResponse.json(
          { error: CHECKOUT_REFUSED_CODE, message: CHECKOUT_REFUSED_MESSAGE },
          { status: 409 }
        );
      }
    }

    // Determine the base URL for redirects
    const baseUrl = process.env.NEXTAUTH_URL ?? "https://shorted.com.au";

    const successParams = new URLSearchParams({
      tier: priceResolution.tier,
      ...(billingInterval === "year" ? { interval: "year" } : {}),
    });
    if (safeReturnUrl !== "/pricing") {
      successParams.set("returnUrl", safeReturnUrl);
    }
    const successUrl = `${baseUrl}/subscribe/success?${successParams.toString()}&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${baseUrl}${appendCanceledParam(safeReturnUrl)}`;

    // Create Stripe checkout session. It reuses only the caller's own customer. With
    // none, Stripe takes the email for a new customer.
    const checkoutSession = await stripe.checkout.sessions.create({
      mode: "subscription",
      payment_method_types: ["card"],
      allow_promotion_codes: true,
      adaptive_pricing: {
        enabled: true,
      },
      customer: ownCustomerId ?? undefined,
      customer_email: ownCustomerId ? undefined : session.user.email,
      client_reference_id: session.user.id,
      metadata: {
        userId: session.user.id,
        userEmail: session.user.email,
        tier,
        interval: billingInterval,
        source: checkoutSource,
        feature: checkoutFeature,
        routeGroup: checkoutRouteGroup,
      },
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_SESSION_LIFETIME_SECONDS,
      // `tier` tells the success page which plan's list to show while the webhook
      // is still on its way. It is display only: the page reads the account's own
      // subscription first, and no feature reads this parameter.
      success_url: successUrl,
      cancel_url: cancelUrl,
      subscription_data: {
        metadata: {
          userId: session.user.id,
          userEmail: session.user.email,
          tier,
          interval: billingInterval,
          source: checkoutSource,
          feature: checkoutFeature,
          routeGroup: checkoutRouteGroup,
        },
      },
    });

    recordProductEvent({
      feature: "payment",
      action: "checkout_create",
      status: "success",
      properties: {
        tier,
        source: checkoutSource,
        gate_feature: checkoutFeature,
        route_group: checkoutRouteGroup,
        duration_ms: Date.now() - started,
      },
    });

    const countryHeader = (
      request.headers.get("cf-ipcountry") ??
      request.headers.get("x-vercel-ip-country") ??
      ""
    )
      .trim()
      .toUpperCase();
    const expectedAud =
      typeof stripePrice.unit_amount === "number"
        ? Math.round(stripePrice.unit_amount / 100)
        : 0;
    scheduleServerFunnelEvent({
      event_name: "begin_checkout",
      origin: "server",
      surface: checkoutRouteGroup,
      source: checkoutSource,
      feature: checkoutFeature,
      tier,
      interval: billingInterval,
      country: /^[A-Z]{2}$/.test(countryHeader) ? countryHeader : "ZZ",
      value_aud: expectedAud,
    });

    return NextResponse.json({ url: checkoutSession.url });
  } catch (error) {
    console.error("Stripe checkout error:", error);
    recordProductEvent({
      feature: "payment",
      action: "checkout_create",
      status: "error",
      properties: {
        tier,
        duration_ms: Date.now() - started,
        error_name: error instanceof Error ? error.name : "Unknown",
      },
    });

    // Check for missing Stripe key
    if (!process.env.STRIPE_SECRET_KEY) {
      return NextResponse.json(
        { error: "Payment processing is not configured. Please contact support." },
        { status: 503 }
      );
    }

    const message =
      error instanceof Error ? error.message : "Failed to create checkout session";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
