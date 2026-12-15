import {
  currentSurface,
  routeGroupFromPath,
  sendFlaggrConversion,
  sendFlaggrEvent,
  sendFunnelBeacon,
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
  const cleanFeature = sanitizeTag(feature);
  const surface = pathname ? routeGroupFromPath(pathname) : currentSurface();
  const props = {
    feature: cleanFeature,
    gate,
    surface,
  };
  sendGaEvent("funnel_gate_hit", props);
  sendFlaggrEvent("funnel_gate_hit", props);
  sendFunnelBeacon({ event_name: "funnel_gate_hit", ...props });
}

/** Fired when a user clicks one of the conversion actions inside a gate prompt. */
export function trackGateCtaClick(
  feature: string,
  gate: FunnelGateStage,
  action: "signin" | "signup" | "checkout" | "pricing",
  pathname?: string | null,
): void {
  const cleanFeature = sanitizeTag(feature);
  const surface = pathname ? routeGroupFromPath(pathname) : currentSurface();
  const props = {
    feature: cleanFeature,
    gate,
    action,
    surface,
  };
  sendGaEvent("funnel_gate_cta", props);
  sendFlaggrEvent("funnel_gate_cta", props);
  sendFunnelBeacon({ event_name: "funnel_gate_cta", ...props });
}

/** Fired when a user subscribes (or confirms subscription) to the Weekly Digest. */
export function trackDigestSubscribe(
  source: string,
  status: "subscribed" | "already_subscribed",
): void {
  const cleanSource = sanitizeTag(source);
  const surface = currentSurface();
  const props = {
    source: cleanSource,
    status,
    surface,
  };
  sendGaEvent("digest_subscribe", props);
  sendFlaggrEvent("digest_subscribe", props);
  if (status === "subscribed") {
    sendFlaggrConversion("digest_subscribe");
  }
  sendFunnelBeacon({ event_name: "digest_subscribe", ...props });
}

/** Fired once when a user views the pricing page. */
export function trackPricingView(canceled = false): void {
  const props = {
    surface: "/pricing",
    canceled,
  };
  sendGaEvent("view_pricing", props);
  sendFlaggrEvent("view_pricing", props);
  sendFunnelBeacon({ event_name: "view_pricing", ...props });
}

/** Fired when a visitor toggles between Annual and Monthly billing on /pricing. */
export function trackPricingIntervalToggle(interval: "month" | "year"): void {
  const props = {
    interval,
    surface: "/pricing",
  };
  sendGaEvent("pricing_interval_toggle", props);
  sendFlaggrEvent("pricing_interval_toggle", props);
  sendFunnelBeacon({ event_name: "pricing_interval_toggle", ...props });
}

/** Fired when an emerging-market visitor copies the regional PPP promo code. */
export function trackPricingPppCopy(promoCode: string): void {
  const source = sanitizeTag(promoCode, "ppp");
  const props = {
    source,
    surface: "/pricing",
  };
  sendGaEvent("pricing_ppp_copy", props);
  sendFlaggrEvent("pricing_ppp_copy", props);
  sendFunnelBeacon({ event_name: "pricing_ppp_copy", ...props });
}

/** Fired when the 3-stock anonymous research capture bar is revealed. */
export function trackResearchCaptureShown(stocksViewed: number): void {
  const props = {
    source: "research_session",
    surface: currentSurface(),
    stocks_viewed: Math.min(20, Math.max(1, Math.floor(stocksViewed))),
  };
  sendGaEvent("research_capture_shown", props);
  sendFlaggrEvent("research_capture_shown", props);
  sendFunnelBeacon({
    event_name: "research_capture_shown",
    source: props.source,
    surface: props.surface,
  });
}

/** Fired when a visitor clicks a CTA inside the 3-stock research capture bar. */
export function trackResearchCaptureCta(action: "signup" | "pricing"): void {
  const props = {
    source: "research_session",
    action,
    surface: currentSurface(),
  };
  sendGaEvent("research_capture_cta", props);
  sendFlaggrEvent("research_capture_cta", props);
  sendFunnelBeacon({ event_name: "research_capture_cta", ...props });
}

/** Fired when a user initiates Stripe Checkout from pricing or an inline gate. */
export function trackCheckoutStart(options: {
  tier: string;
  interval?: "month" | "year";
  source: string;
  feature?: string;
  pathname?: string | null;
}): void {
  const tier = sanitizeTag(options.tier, "premium");
  const source = sanitizeTag(options.source, "pricing");
  const feature = sanitizeTag(options.feature, "general");
  const surface = options.pathname
    ? routeGroupFromPath(options.pathname)
    : currentSurface();
  const interval = options.interval;
  const gaProps = {
    currency: "AUD",
    tier,
    ...(interval ? { interval } : {}),
    source,
    feature,
    surface,
  };
  sendGaEvent("begin_checkout", gaProps);
  sendFlaggrEvent("begin_checkout", gaProps);
  const valueAud =
    tier === "api_access"
      ? interval === "year"
        ? 180
        : 20
      : interval === "year"
        ? 36
        : 4;
  sendFlaggrConversion("begin_checkout", valueAud);
  sendFunnelBeacon({
    event_name: "begin_checkout",
    tier,
    interval: interval ?? "month",
    source,
    feature,
    surface,
    value_aud: valueAud,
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
  const normalizedTier = options.tier === "apiAccess" ? "api_access" : "premium";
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
  sendFlaggrEvent("purchase", {
    currency: "AUD",
    value,
    tier: normalizedTier,
    interval: isAnnual ? "year" : "month",
    confirmed: options.confirmed,
    surface: "/subscribe/*",
  });
  sendFlaggrConversion("purchase", value);
  sendFunnelBeacon({
    event_name: "purchase",
    tier: normalizedTier,
    interval: isAnnual ? "year" : "month",
    surface: "/subscribe/*",
    value_aud: value,
    confirmed: options.confirmed,
  });
}
