/**
 * The one place that talks to `window.gtag`.
 *
 * Extracted from `rate-limit-analytics.ts` when a second event family (the
 * developer / API-key surface) needed the same guarantees. Duplicating the
 * guard would mean two places to get the safety properties wrong.
 *
 * Invariants — every caller inherits these, none may regress:
 *  - **Never throws.** Analytics must not be able to break a render or a retry.
 *  - **No-op when GA is absent** (SSR, adblocked, not yet loaded, not
 *    configured). `window.gtag` is installed by `deferred-google-analytics.tsx`
 *    on idle, so it is genuinely missing for the first seconds of a session.
 *  - **Only a dependency-free hostname guard.** Keeps this tiny in shared chunks, which
 *    matters for the 5% first-load budget on `/`, `/top` and `/statistics`.
 *  - **Production hosts only.** No events from localhost or preview, even if
 *    a test installs a gtag stub.
 *  - **Low cardinality, no PII.** Enforced by callers: only enumerated params,
 *    route *groups* rather than paths, never a raw query string.
 */

import { canCollectAnalytics } from "./analytics-host";

type Gtag = (...args: unknown[]) => void;

/**
 * Resolve `window.gtag` at call time.
 *
 * Read through an index cast (as `web-vitals.ts` does) rather than a typed
 * global — these modules are imported by client components that are also pulled
 * through server rendering.
 */
function resolveGtag(): Gtag | undefined {
  if (!canCollectAnalytics()) return undefined;
  const candidate = (window as unknown as Record<string, unknown>).gtag;
  return typeof candidate === "function" ? (candidate as Gtag) : undefined;
}

/** Values GA4 accepts as an event parameter without further coercion. */
export type GaEventParams = Record<string, string | number | boolean>;

/**
 * Send one GA4 event. Returns nothing and cannot fail.
 *
 * Dedupe is the caller's job: "shown once per occurrence" and "clicked twice"
 * are both real, and only the call site knows which it is looking at.
 */
export function sendGaEvent(name: string, params: GaEventParams = {}): void {
  try {
    const gtag = resolveGtag();
    if (!gtag) return; // GA blocked / not yet loaded / not configured → no-op.
    gtag("event", name, params);
  } catch {
    // Analytics must never surface to the user or break a retry.
  }
}

/**
 * Dispatch a low-cardinality, non-PII custom event to Flaggr (`a-0.1.13.js+`).
 * Listened to by Flaggr's browser script (`window.addEventListener("flaggr:event")`).
 * No-op outside production hosts, during SSR, or when DNT is enabled.
 */
export function sendFlaggrEvent(
  name: string,
  properties?: GaEventParams,
): void {
  try {
    if (
      typeof window === "undefined" ||
      typeof CustomEvent === "undefined" ||
      !canCollectAnalytics()
    ) {
      return;
    }
    if (typeof navigator !== "undefined" && navigator.doNotTrack === "1") {
      return;
    }
    window.dispatchEvent(
      new CustomEvent("flaggr:event", {
        detail: properties ? { name, properties } : { name },
      }),
    );
  } catch {
    // Telemetry must never throw.
  }
}

/**
 * Dispatch a Flaggr conversion event (`window.addEventListener("flaggr:conversion")`)
 * with an optional numeric AUD value for revenue attribution.
 */
export function sendFlaggrConversion(name: string, value?: number): void {
  try {
    if (
      typeof window === "undefined" ||
      typeof CustomEvent === "undefined" ||
      !canCollectAnalytics()
    ) {
      return;
    }
    if (typeof navigator !== "undefined" && navigator.doNotTrack === "1") {
      return;
    }
    const detail =
      typeof value === "number" && Number.isFinite(value)
        ? { name, value }
        : { name };
    window.dispatchEvent(new CustomEvent("flaggr:conversion", { detail }));
  } catch {
    // Telemetry must never throw.
  }
}

export interface FlaggrErrorContext {
  boundary?: string;
  digest?: string;
  handled?: boolean;
  flags?: GaEventParams;
}

/**
 * Report a caught frontend/React boundary error to Flaggr (`a-0.1.15.js+`) so
 * it is automatically stamped with the active feature flag snapshot (including
 * edge/API flags propagated via `X-Flaggr-Flags`).
 *
 * Fire-and-forget, zero UX impact: never throws, no-op off production hosts or
 * when DNT is set, and buffers up to 5 early errors in `__FLAGGR_ERROR_QUEUE__`
 * if a crash happens before the async analytics collector finishes loading.
 */
export function reportFlaggrError(
  error: unknown,
  context: FlaggrErrorContext = {},
): void {
  try {
    if (
      typeof window === "undefined" ||
      typeof CustomEvent === "undefined" ||
      !canCollectAnalytics()
    ) {
      return;
    }
    if (typeof navigator !== "undefined" && navigator.doNotTrack === "1") {
      return;
    }
    const errObj =
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : { message: typeof error === "string" ? error : String(error ?? "Unknown error") };
    const detail = {
      error: errObj,
      boundary: context.boundary,
      digest: context.digest,
      handled: context.handled ?? true,
      ...(context.flags ? { flags: context.flags } : {}),
    };
    const ev = new CustomEvent("flaggr:error", { cancelable: true, detail });
    // Flaggr's a-0.1.15.js calls preventDefault() when it consumes the event.
    // If no listener handled it yet, buffer up to 5 early errors for startup drain.
    if (window.dispatchEvent(ev)) {
      const win = window as unknown as { __FLAGGR_ERROR_QUEUE__?: unknown[] };
      if (!Array.isArray(win.__FLAGGR_ERROR_QUEUE__)) {
        win.__FLAGGR_ERROR_QUEUE__ = [];
      }
      if (win.__FLAGGR_ERROR_QUEUE__.length < 5) {
        win.__FLAGGR_ERROR_QUEUE__.push(detail);
      }
    }
  } catch {
    // Telemetry must never throw or block recovery UI.
  }
}

/**
 * Send a low-cardinality funnel event to Shorted's first-party beacon
 * (`/api/analytics/funnel`) so monetisation funnels remain observable in Paprika
 * and Postgres even when third-party analytics are blocked.
 */
export function sendFunnelBeacon(payload: Record<string, string | number | boolean>): void {
  try {
    if (typeof window === "undefined" || !canCollectAnalytics()) return;
    if (typeof navigator !== "undefined" && navigator.doNotTrack === "1") return;
    const body = JSON.stringify(payload);
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/analytics/funnel", blob)) return;
    }
    if (typeof fetch === "function") {
      void fetch("/api/analytics/funnel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
        credentials: "same-origin",
      }).catch(() => undefined);
    }
  } catch {
    // Telemetry must never throw.
  }
}

/**
 * Collapse a pathname to a low-cardinality route group.
 *
 * `/shorts/BHP` → `/shorts/*`, `/housing/nsw/bondi` → `/housing/*`, `/` → `/`.
 * Only the first segment is kept, so per-stock and per-suburb pages cannot
 * explode GA's cardinality. Anything unexpected becomes `/other`.
 */
export function routeGroupFromPath(pathname: string | null | undefined): string {
  if (typeof pathname !== "string") return "/other";
  const trimmed = pathname.split("?")[0]!.split("#")[0]!;
  const segments = trimmed.split("/").filter(Boolean);
  if (segments.length === 0) return "/";
  const first = segments[0]!.toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,40}$/.test(first)) return "/other";
  return segments.length > 1 ? `/${first}/*` : `/${first}`;
}

/** The current route group, read from the browser. Safe on the server. */
export function currentSurface(): string {
  if (typeof window === "undefined") return "/other";
  try {
    return routeGroupFromPath(window.location?.pathname);
  } catch {
    return "/other";
  }
}
