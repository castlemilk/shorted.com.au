import {
  currentSurface,
  routeGroupFromPath,
  sendGaEvent,
} from "~/@/lib/analytics-events";

export type FunnelGateStage = "signin" | "premium";

function sanitizeTag(value: string | undefined, fallback = "unknown"): string {
  if (!value) return fallback;
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, "_")
    .slice(0, 48);
  return cleaned || fallback;
}

/** Fired when a visitor or signed-in user hits a metered or hard feature gate. */
export function trackGateHit(
  feature: string,
  gate: FunnelGateStage,
  pathname?: string | null,
): void {
  sendGaEvent("funnel_gate_hit", {
    feature: sanitizeTag(feature),
    gate,
    surface: pathname ? routeGroupFromPath(pathname) : currentSurface(),
  });
}

/** Fired when a user clicks one of the conversion actions inside a gate prompt. */
export function trackGateCtaClick(
  feature: string,
  gate: FunnelGateStage,
  action: "signin" | "signup" | "checkout" | "pricing",
  pathname?: string | null,
): void {
  sendGaEvent("funnel_gate_cta", {
    feature: sanitizeTag(feature),
    gate,
    action,
    surface: pathname ? routeGroupFromPath(pathname) : currentSurface(),
  });
}

/** Fired when a user subscribes (or confirms subscription) to the Weekly Digest. */
export function trackDigestSubscribe(
  source: string,
  status: "subscribed" | "already_subscribed",
): void {
  sendGaEvent("digest_subscribe", {
    source: sanitizeTag(source),
    status,
    surface: currentSurface(),
  });
}

/** Fired once when a user views the pricing page. */
export function trackPricingView(canceled = false): void {
  sendGaEvent("view_pricing", {
    surface: "/pricing",
    canceled,
  });
}

/** Fired when a user initiates Stripe Checkout from pricing or an inline gate. */
export function trackCheckoutStart(options: {
  tier: string;
  interval?: "month" | "year";
  source: string;
  feature?: string;
  pathname?: string | null;
}): void {
  sendGaEvent("begin_checkout", {
    currency: "AUD",
    tier: sanitizeTag(options.tier, "premium"),
    ...(options.interval ? { interval: options.interval } : {}),
    source: sanitizeTag(options.source, "pricing"),
    feature: sanitizeTag(options.feature, "general"),
    surface: options.pathname
      ? routeGroupFromPath(options.pathname)
      : currentSurface(),
  });
}

/** Fired once per checkout session on `/subscribe/success`. */
export function trackPurchaseComplete(options: {
  tier: "premium" | "apiAccess";
  interval?: "month" | "year";
  confirmed: boolean;
  transactionId?: string;
}): void {
  const isAnnual = options.interval === "year";
  const value =
    options.tier === "apiAccess"
      ? isAnnual
        ? 180
        : 20
      : isAnnual
        ? 36
        : 4;
  sendGaEvent("purchase", {
    currency: "AUD",
    value,
    tier: options.tier,
    ...(options.interval ? { interval: options.interval } : {}),
    confirmed: options.confirmed,
    ...(options.transactionId
      ? { transaction_id: options.transactionId.slice(0, 64) }
      : {}),
  });
}
