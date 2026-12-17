/**
 * Rolling 30-day client-side usage meter for the 3-stage PLG funnel:
 *   Anonymous (try free N times) -> Free Account (higher quota) -> Premium (unlimited)
 *
 * Anonymous and signed-in free buckets are stored separately so a visitor who
 * hits the anonymous cap and creates a free account immediately receives their
 * full free-account allowance.
 */

export type FunnelTier = "anonymous" | "free" | "premium";
export type GateStage = "none" | "signin" | "premium";

export interface MeteredFeatureConfig {
  /** Plain-language name used in quota labels and gate headings. */
  label: string;
  /** Short plural noun for meter readouts (e.g. "exports", "filter runs"). */
  unitPlural: string;
  /** Rolling 30-day allowance for anonymous visitors. */
  anonymousLimit: number;
  /** Rolling 30-day allowance for signed-in free accounts (Infinity = unlimited). */
  freeLimit: number;
  /** Plain description of what signing in adds. */
  signinBenefit: string;
  /** Plain description of what Premium adds. */
  premiumBenefit: string;
}

export const METERED_FEATURES = {
  screener_export: {
    label: "Screener data export",
    unitPlural: "exports",
    anonymousLimit: 1,
    freeLimit: 3,
    signinBenefit: "Sign in free for 3 screener exports every 30 days and unlimited custom filter runs.",
    premiumBenefit: "Unlimited CSV, JSON and YAML exports, plus AI chat and email short-interest alerts.",
  },
  screener_search: {
    label: "Custom screener filters",
    unitPlural: "filter runs",
    anonymousLimit: 3,
    freeLimit: Infinity,
    signinBenefit: "Create a free account for unlimited custom screener filter runs and saved presets.",
    premiumBenefit: "Unlimited screener runs, exports, AI chat and email short-interest alerts.",
  },
  tear_sheet_export: {
    label: "Analyst tear-sheet export",
    unitPlural: "exports",
    anonymousLimit: 2,
    freeLimit: 5,
    signinBenefit: "Sign in free for 5 analyst tear-sheet exports every 30 days and saved watchlists.",
    premiumBenefit: "Unlimited Markdown and CSV tear-sheet exports, plus AI chat and email alerts.",
  },
  portfolio_stress_export: {
    label: "Portfolio stress-test report",
    unitPlural: "exports",
    anonymousLimit: 2,
    freeLimit: 5,
    signinBenefit: "Sign in free for 5 stress-test exports every 30 days and persistent portfolio tracking.",
    premiumBenefit: "Unlimited stress-test exports plus automated email alerts when holdings spike.",
  },
  calculator_ticker: {
    label: "Custom stock model",
    unitPlural: "ticker models",
    anonymousLimit: 3,
    freeLimit: Infinity,
    signinBenefit: "Sign in free to model unlimited ASX tickers across Squeeze, Reverse-DCF, Portfolio and Backtest tools.",
    premiumBenefit: "Unlimited modelling plus AI chat and email short-interest alerts.",
  },
  divergence_export: {
    label: "Divergence signal export",
    unitPlural: "exports",
    anonymousLimit: 1,
    freeLimit: 3,
    signinBenefit: "Sign in free for 3 divergence feed exports every 30 days and full saved watchlists.",
    premiumBenefit: "Unlimited CSV exports across Divergence, Screener, Tear Sheets and Backtests, plus AI chat and email alerts.",
  },
  peak_replay_export: {
    label: "Peak-short replay export",
    unitPlural: "exports",
    anonymousLimit: 2,
    freeLimit: 5,
    signinBenefit: "Sign in free for 5 historical replay exports every 30 days and unlimited ticker backtests.",
    premiumBenefit: "Unlimited historical replay and backtest CSV exports, plus AI chat and email short-interest alerts.",
  },
  strategy_trades_export: {
    label: "Strategy trade-ledger export",
    unitPlural: "exports",
    anonymousLimit: 1,
    freeLimit: 3,
    signinBenefit: "Sign in free for 3 strategy trade-ledger CSV exports every 30 days.",
    premiumBenefit: "Unlimited strategy trade-ledger and backtest CSV exports, plus AI chat and email alerts.",
  },
  backtest_export: {
    label: "Short-interest backtest export",
    unitPlural: "exports",
    anonymousLimit: 1,
    freeLimit: 3,
    signinBenefit: "Sign in free for 3 custom backtest CSV exports every 30 days and unlimited ticker runs.",
    premiumBenefit: "Unlimited custom backtest exports, plus AI chat and automated email short-interest alerts.",
  },
  ai_thesis_brief: {
    label: "AI short-thesis brief",
    unitPlural: "briefs",
    anonymousLimit: 0,
    freeLimit: 0,
    signinBenefit: "Upgrade to Premium for 1-click cited AI short-thesis briefs grounded in ASIC reports and ASX filings.",
    premiumBenefit: "Run up to 40 on-demand cited AI briefs per day, plus 50 email alerts and unlimited research packet exports.",
  },
  radar_export: {
    label: "ASX radar table & CSV export",
    unitPlural: "exports",
    anonymousLimit: 1,
    freeLimit: 3,
    signinBenefit: "Sign in free for 40 radar rows and 3 CSV exports every 30 days across Squeeze Radar, Capital Raisings, T+1 Short Flow, and Cash Runway.",
    premiumBenefit: "Unlock all 200+ rows, unlimited CSV exports, AI chat, and automated email alerts across every ASX radar.",
  },
} as const satisfies Record<string, MeteredFeatureConfig>;

export type MeteredFeatureKey = keyof typeof METERED_FEATURES;

export interface FeatureUsageState {
  feature: MeteredFeatureKey;
  tier: FunnelTier;
  used: number;
  limit: number;
  remaining: number;
  isUnlimited: boolean;
  allowed: boolean;
  gate: GateStage;
}

const STORAGE_KEY = "shorted_usage_meter_v1";
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

type StoredBuckets = Record<string, number[]>;

function bucketKey(feature: MeteredFeatureKey, tier: Exclude<FunnelTier, "premium">): string {
  return `${tier}:${feature}`;
}

function readBuckets(): StoredBuckets {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: StoredBuckets = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        out[k] = v.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeBuckets(buckets: StoredBuckets): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buckets));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function pruneTimestamps(timestamps: readonly number[], nowMs: number): number[] {
  const cutoff = nowMs - WINDOW_MS;
  return timestamps.filter((ts) => ts >= cutoff && ts <= nowMs + 60_000);
}

export function getFeatureLimit(feature: MeteredFeatureKey, tier: FunnelTier): number {
  if (tier === "premium") return Infinity;
  const cfg = METERED_FEATURES[feature];
  return tier === "free" ? cfg.freeLimit : cfg.anonymousLimit;
}

export function getFeatureUsage(
  feature: MeteredFeatureKey,
  tier: FunnelTier,
  nowMs: number = Date.now(),
): FeatureUsageState {
  const limit = getFeatureLimit(feature, tier);
  if (!Number.isFinite(limit)) {
    return {
      feature,
      tier,
      used: 0,
      limit: Infinity,
      remaining: Infinity,
      isUnlimited: true,
      allowed: true,
      gate: "none",
    };
  }

  const buckets = readBuckets();
  const key = bucketKey(feature, tier === "free" ? "free" : "anonymous");
  const active = pruneTimestamps(buckets[key] ?? [], nowMs);
  const used = active.length;
  const remaining = Math.max(0, limit - used);
  const allowed = remaining > 0;
  const gate: GateStage = allowed
    ? "none"
    : tier === "anonymous"
      ? "signin"
      : "premium";

  return {
    feature,
    tier,
    used,
    limit,
    remaining,
    isUnlimited: false,
    allowed,
    gate,
  };
}

/**
 * Checks whether the caller has remaining quota. If allowed, records one use
 * and returns the updated state with `allowed: true`. If exhausted, records
 * nothing and returns `allowed: false` with the next conversion `gate`.
 */
export function consumeFeatureUse(
  feature: MeteredFeatureKey,
  tier: FunnelTier,
  nowMs: number = Date.now(),
): FeatureUsageState {
  const current = getFeatureUsage(feature, tier, nowMs);
  if (current.isUnlimited) {
    return current;
  }
  if (!current.allowed) {
    return current;
  }

  const buckets = readBuckets();
  const key = bucketKey(feature, tier === "free" ? "free" : "anonymous");
  const active = pruneTimestamps(buckets[key] ?? [], nowMs);
  active.push(nowMs);
  buckets[key] = active;
  writeBuckets(buckets);

  const used = active.length;
  const remaining = Math.max(0, current.limit - used);
  return {
    feature,
    tier,
    used,
    limit: current.limit,
    remaining,
    isUnlimited: false,
    allowed: true,
    gate: "none",
  };
}

export function resetUsageMeterForTests(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

const TIER_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedViewerTier: { tier: FunnelTier; expiresAt: number } | null = null;
let inflightViewerLookup: Promise<FunnelTier> | null = null;

/**
 * Lightweight, zero-dependency tier resolver for client components.
 * Uses native `fetch("/api/auth/session")` + `fetch("/api/subscription/status")`
 * so public ISR routes never pull `next-auth/react` or `@tanstack/react-query`.
 */
export async function resolveViewerTier(): Promise<FunnelTier> {
  if (cachedViewerTier && cachedViewerTier.expiresAt > Date.now()) {
    return cachedViewerTier.tier;
  }
  if (!inflightViewerLookup) {
    inflightViewerLookup = (async (): Promise<FunnelTier> => {
      try {
        const res = await fetch("/api/auth/session", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!res.ok) return "anonymous";
        const session = (await res.json()) as {
          user?: { id?: string; email?: string };
        } | null;
        if (!session?.user) {
          cachedViewerTier = { tier: "anonymous", expiresAt: Date.now() + 60_000 };
          return "anonymous";
        }
        const subRes = await fetch("/api/subscription/status", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!subRes.ok) return "free";
        const info = (await subRes.json()) as {
          isPremium?: boolean;
          lookupFailed?: boolean;
        };
        if (info.lookupFailed) return "free";
        const resolved: FunnelTier = info.isPremium ? "premium" : "free";
        cachedViewerTier = {
          tier: resolved,
          expiresAt: Date.now() + TIER_CACHE_TTL_MS,
        };
        return resolved;
      } catch {
        return "anonymous";
      }
    })().finally(() => {
      inflightViewerLookup = null;
    });
  }
  return inflightViewerLookup;
}

export function getCachedViewerTier(): FunnelTier {
  return cachedViewerTier && cachedViewerTier.expiresAt > Date.now()
    ? cachedViewerTier.tier
    : "anonymous";
}

export async function consumeWithResolvedTier(
  feature: MeteredFeatureKey,
): Promise<{ state: FeatureUsageState; message: string }> {
  const tier = await resolveViewerTier();
  const state = consumeFeatureUse(feature, tier);
  const cfg = METERED_FEATURES[feature];
  const message =
    state.gate === "signin" ? cfg.signinBenefit : cfg.premiumBenefit;
  return { state, message };
}
