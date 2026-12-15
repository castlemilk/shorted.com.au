import { after } from "next/server";
import { buildApiUrl, getServerShortsApiUrl } from "~/app/actions/config";
import { internalServiceSecret } from "~/server/internal-service-secret";

export type ServerFunnelEventName =
  | "funnel_gate_hit"
  | "funnel_gate_cta"
  | "digest_subscribe"
  | "view_pricing"
  | "pricing_interval_toggle"
  | "pricing_ppp_copy"
  | "research_capture_shown"
  | "research_capture_cta"
  | "sign_up"
  | "begin_checkout"
  | "purchase"
  | "subscription_activated"
  | "subscription_canceled"
  | "payment_failed";

export interface ServerFunnelEventInput {
  event_name: ServerFunnelEventName;
  origin: "client" | "server";
  surface?: string;
  source?: string;
  feature?: string;
  gate?: string;
  action?: string;
  tier?: string;
  interval?: string;
  country?: string;
  value_aud?: number;
}

const FORWARD_TIMEOUT_MS = 1500;

/**
 * Forward one validated, non-PII monetisation funnel event to `shorts-api`
 * (`POST /api/internal/funnel-events`), which records Prometheus counters and
 * batches inserts into `public.funnel_events`.
 *
 * Best-effort and fail-open: telemetry must never throw or delay checkout,
 * webhook handling, or page navigation.
 */
export async function recordServerFunnelEvent(
  input: ServerFunnelEventInput,
): Promise<boolean> {
  let targetUrl: string;
  let secret: string;
  try {
    const endpoint = getServerShortsApiUrl();
    if (!endpoint) return false;
    targetUrl = buildApiUrl(endpoint, "/api/internal/funnel-events");
    secret = internalServiceSecret();
  } catch {
    return false;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FORWARD_TIMEOUT_MS);

  try {
    const res = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": secret,
      },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Schedule a server funnel event strictly AFTER the HTTP response has flushed
 * via Next.js `after()` (0 ms added to checkout, webhook, or beacon latency).
 * Falls back to fire-and-forget when invoked outside a Next request lifecycle
 * (such as unit tests).
 */
export function scheduleServerFunnelEvent(input: ServerFunnelEventInput): void {
  try {
    after(() => recordServerFunnelEvent(input));
  } catch {
    void recordServerFunnelEvent(input);
  }
}
