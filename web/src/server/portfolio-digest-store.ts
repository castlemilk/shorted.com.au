import { buildApiUrl, getServerShortsApiUrl } from "~/app/actions/config";
import { internalServiceSecret } from "~/server/internal-service-secret";

export interface PersistedPortfolioHolding {
  symbol: string;
  shares: number;
  averagePrice?: number | null;
}

export interface PersistedPortfolioDigestSubscription {
  userId: string;
  email: string;
  recipientName?: string;
  holdings: PersistedPortfolioHolding[];
  enabled: boolean;
  cadence: "weekly";
  unsubscribeToken?: string;
  lastSentAt?: string | null;
  unsubscribedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

const REQUEST_TIMEOUT_MS = 5000;

async function callInternalPortfolioDigest<T>(
  path: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  let targetUrl: string;
  let secret: string;
  try {
    const endpoint = getServerShortsApiUrl();
    if (!endpoint) {
      return {
        ok: false,
        status: 503,
        data: null,
        error: "Shorts API endpoint is not configured.",
      };
    }
    targetUrl = buildApiUrl(endpoint, path);
    secret = internalServiceSecret();
  } catch (err) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: err instanceof Error ? err.message : "Internal config unavailable.",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(targetUrl, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": secret,
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: T | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as T;
      } catch {
        parsed = null;
      }
    }
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      ...(res.ok ? {} : { error: text || `HTTP ${res.status}` }),
    };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: err instanceof Error ? err.message : "Network error",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getPortfolioDigestSubscription(userId: string): Promise<{
  ok: boolean;
  subscribed: boolean;
  subscription: PersistedPortfolioDigestSubscription | null;
  error?: string;
}> {
  const res = await callInternalPortfolioDigest<{
    subscribed?: boolean;
    subscription?: PersistedPortfolioDigestSubscription;
  }>(`/api/internal/portfolio-digest?user_id=${encodeURIComponent(userId)}`, {
    method: "GET",
  });
  if (res.status === 404) {
    return { ok: true, subscribed: false, subscription: null };
  }
  if (!res.ok) {
    return {
      ok: false,
      subscribed: false,
      subscription: null,
      error: res.error,
    };
  }
  return {
    ok: true,
    subscribed: Boolean(res.data?.subscribed),
    subscription: res.data?.subscription ?? null,
  };
}

export async function upsertPortfolioDigestSubscription(input: {
  userId: string;
  email: string;
  recipientName?: string | null;
  holdings: PersistedPortfolioHolding[];
  enabled: boolean;
}): Promise<{
  ok: boolean;
  status: number;
  subscribed: boolean;
  subscription: PersistedPortfolioDigestSubscription | null;
  error?: string;
}> {
  const res = await callInternalPortfolioDigest<{
    ok?: boolean;
    subscribed?: boolean;
    subscription?: PersistedPortfolioDigestSubscription;
  }>("/api/internal/portfolio-digest", {
    method: "PUT",
    body: JSON.stringify({
      userId: input.userId,
      email: input.email,
      recipientName: input.recipientName ?? "",
      holdings: input.holdings,
      enabled: input.enabled,
    }),
  });
  return {
    ok: res.ok && Boolean(res.data?.ok),
    status: res.status,
    subscribed: Boolean(res.data?.subscribed),
    subscription: res.data?.subscription ?? null,
    error: res.error,
  };
}

export async function listActivePortfolioDigestSubscriptions(
  limit = 200,
): Promise<{
  ok: boolean;
  subscriptions: PersistedPortfolioDigestSubscription[];
  error?: string;
}> {
  const res = await callInternalPortfolioDigest<{
    count?: number;
    subscriptions?: PersistedPortfolioDigestSubscription[];
  }>(`/api/internal/portfolio-digest/active?limit=${encodeURIComponent(String(limit))}`, {
    method: "GET",
  });
  if (!res.ok) {
    return { ok: false, subscriptions: [], error: res.error };
  }
  return { ok: true, subscriptions: res.data?.subscriptions ?? [] };
}

export async function markPortfolioDigestSent(
  userIds: string[],
): Promise<{ ok: boolean; updated: number; error?: string }> {
  if (userIds.length === 0) return { ok: true, updated: 0 };
  const res = await callInternalPortfolioDigest<{
    ok?: boolean;
    updated?: number;
  }>("/api/internal/portfolio-digest/mark-sent", {
    method: "POST",
    body: JSON.stringify({ userIds }),
  });
  return {
    ok: res.ok && Boolean(res.data?.ok),
    updated: res.data?.updated ?? 0,
    error: res.error,
  };
}

export async function unsubscribePortfolioDigestByToken(
  token: string,
): Promise<{ ok: boolean; unsubscribed: boolean; error?: string }> {
  const res = await callInternalPortfolioDigest<{
    ok?: boolean;
    unsubscribed?: boolean;
  }>("/api/internal/portfolio-digest/unsubscribe", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
  return {
    ok: res.ok && Boolean(res.data?.ok),
    unsubscribed: Boolean(res.data?.unsubscribed),
    error: res.error,
  };
}
