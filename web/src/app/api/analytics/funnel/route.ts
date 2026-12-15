import { type NextRequest, NextResponse } from "next/server";
import { rateLimit } from "~/@/lib/rate-limit";
import {
  scheduleServerFunnelEvent,
  type ServerFunnelEventName,
} from "~/server/funnel-events";

export const dynamic = "force-dynamic";

const ALLOWED_CLIENT_EVENTS = new Set<ServerFunnelEventName>([
  "funnel_gate_hit",
  "funnel_gate_cta",
  "digest_subscribe",
  "view_pricing",
  "pricing_interval_toggle",
  "pricing_ppp_copy",
  "research_capture_shown",
  "research_capture_cta",
  "sign_up",
  "begin_checkout",
  "purchase",
]);

function readCountry(request: NextRequest): string {
  const raw =
    request.headers.get("cf-ipcountry") ??
    request.headers.get("x-vercel-ip-country") ??
    "";
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : "ZZ";
}

function readString(value: unknown, maxLen = 64): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function readValueAud(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100000, Math.round(value)));
}

/**
 * First-party browser beacon for low-cardinality monetisation funnel events.
 * Forwards validated events to `shorts-api` (`/api/internal/funnel-events`)
 * for Prometheus counters + Postgres `funnel_events` persistence so funnels
 * stay observable in Paprika even when third-party analytics are blocked.
 */
export async function POST(request: NextRequest) {
  const rl = await rateLimit(request, {
    anonymousLimit: 60,
    authenticatedLimit: 120,
    windowSeconds: 60,
  });
  if (!rl.success) {
    return rl.response;
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const eventName = readString(body.event_name, 48)?.toLowerCase() as
    | ServerFunnelEventName
    | undefined;
  if (!eventName || !ALLOWED_CLIENT_EVENTS.has(eventName)) {
    return NextResponse.json({ error: "Unsupported event_name" }, { status: 400 });
  }

  scheduleServerFunnelEvent({
    event_name: eventName,
    origin: "client",
    surface: readString(body.surface, 64),
    source: readString(body.source, 64),
    feature: readString(body.feature, 64),
    gate: readString(body.gate, 32),
    action: readString(body.action, 32) ?? readString(body.status, 32),
    tier: readString(body.tier, 32),
    interval: readString(body.interval, 16),
    country: readCountry(request),
    value_aud: readValueAud(body.value_aud),
  });

  return new NextResponse(null, { status: 202 });
}
