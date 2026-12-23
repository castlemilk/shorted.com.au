// A Flaggr snapshot client and local boolean evaluator for the web middleware.
//
// Ported from the Cloudflare edge worker (services/edge-worker/worker.js:
// isShortsVkeFlaggrConfigured, fetchFlaggrEdgeSnapshot,
// evaluateFlaggrBooleanLocally, rolloutBucket). The evaluation semantics are
// the worker's, line for line, so one flag definition means the same thing in
// both places; flaggr.test.ts carries the worker's cases.
//
// The middleware runs on the edge runtime: no Node APIs, no imports. The
// snapshot is one GET of every flag in the service
// (`GET {FLAGGR_API_URL}/api/sdk/v1/flags?serviceId=&environment=`), held in
// module scope for 30 s and served stale for up to 5 min while a refresh runs
// in the background. Nothing here throws: any failure reads as "no snapshot",
// which the uplift gate turns into the classic site.
//
// The fetch follows the worker as of 1a737d802 (#1220, #1221): a response whose
// body is not read (404/405, 304, any other non-2xx) has its body cancelled so
// the connection is released, and a refresh holds its slot for at most
// max(timeout + 1 s, 5 s), so one that never settles cannot block every later
// refresh. One deliberate difference: concurrent requests on a cold instance
// share the one fetch here (bounded by the cold-start wait), where the worker
// starts one per request. Cloudflare forbids a request to wait on another
// request's I/O; Next's middleware runtime does not, and sharing keeps a burst
// of cold requests to one Flaggr call. Flaggr has no PoP cache here either.
//
// Server only. FLAGGR_API_KEY is a secret; never give it a NEXT_PUBLIC_ name.

export const FLAGGR_DEFAULT_URL = "https://flaggr.dev";
/** A snapshot younger than this is used without a refresh. */
export const FLAGGR_SNAPSHOT_TTL_MS = 30_000;
/** A snapshot older than this is never served. */
export const FLAGGR_SNAPSHOT_MAX_STALE_MS = 300_000;
/** One snapshot fetch gives up after this long. */
export const FLAGGR_FETCH_TIMEOUT_MS = 1_000;
/** After a failed fetch (timeout, network, 5xx), no new fetch for this long. */
export const FLAGGR_ERROR_COOLDOWN_MS = 5_000;
/**
 * The longest a fetch keeps its slot (the worker's refresh lock): after this a
 * fetch that has not settled is ignored and the next request starts another.
 */
export function flaggrRefreshLockMs(timeoutMs: number): number {
  return Math.max(timeoutMs + 1_000, 5_000);
}
/**
 * How long a request waits for a snapshot it does not have yet. Past this the
 * request goes on without one (the classic site) and the fetch finishes in the
 * background for the requests after it.
 */
export const FLAGGR_COLD_START_WAIT_MS = 300;

export interface FlaggrConfig {
  apiKey: string;
  serviceId: string;
  environment: string;
  apiUrl: string;
}

export interface FlaggrOverride {
  name?: string;
  identifiers?: unknown[];
  value?: unknown;
  priority?: unknown;
}

export interface FlaggrCondition {
  property?: unknown;
  operator?: unknown;
  value?: unknown;
}

export interface FlaggrTargetingRule {
  conditions?: FlaggrCondition[];
  conditionOperator?: unknown;
  rolloutPercentage?: unknown;
  value?: unknown;
}

/** One flag as the snapshot endpoint returns it (only what evaluation reads). */
export interface FlaggrFlag {
  key?: string;
  type?: string;
  enabled?: boolean;
  defaultValue?: unknown;
  overrides?: FlaggrOverride[];
  targeting?: FlaggrTargetingRule[];
}

export interface FlaggrSnapshot {
  flags: Record<string, FlaggrFlag>;
  etag: string | null;
  fetchedAt: number;
}

/** The evaluation context: who is asking. Only ids, never other user data. */
export interface FlaggrEvalContext {
  targetingKey?: string;
  userId?: string;
  email?: string;
  canaryTarget?: string;
  [property: string]: unknown;
}

type EnvLike = Record<string, string | undefined>;

/**
 * The Flaggr settings from the environment, or null when the gate is not
 * configured (FLAGGR_API_KEY and FLAGGR_SERVICE_ID are both required, as in
 * the worker's isShortsVkeFlaggrConfigured).
 */
export function readFlaggrConfig(env: EnvLike = process.env): FlaggrConfig | null {
  const apiKey = typeof env.FLAGGR_API_KEY === "string" ? env.FLAGGR_API_KEY.trim() : "";
  const serviceId = typeof env.FLAGGR_SERVICE_ID === "string" ? env.FLAGGR_SERVICE_ID.trim() : "";
  if (!apiKey || !serviceId) return null;
  const environment = env.FLAGGR_ENVIRONMENT?.trim();
  const apiUrl = env.FLAGGR_API_URL?.trim().replace(/\/+$/, "");
  return {
    apiKey,
    serviceId,
    environment: environment ? environment : "production",
    apiUrl: apiUrl ? apiUrl : FLAGGR_DEFAULT_URL,
  };
}

// ---------------------------------------------------------------------------
// Local evaluation (the worker's semantics)
// ---------------------------------------------------------------------------

/** Deterministic 0..99 bucket (FNV-1a 32-bit) for percentage rollouts. */
export function rolloutBucket(seed: unknown): number {
  let h = 0x811c9dc5;
  const s = String(seed || "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % 100;
}

function matchTargetingCondition(cond: FlaggrCondition | null | undefined, evalCtx: FlaggrEvalContext): boolean {
  if (!cond || typeof cond.property !== "string") return false;
  const actual = evalCtx[cond.property];
  if (actual === undefined || actual === null) return false;
  const actualStr = String(actual);
  const target = cond.value;
  switch (cond.operator) {
    case "equals":
      return actualStr === String(target);
    case "not_equals":
      return actualStr !== String(target);
    case "in":
      return Array.isArray(target) && target.some((v) => String(v) === actualStr);
    case "not_in":
      return Array.isArray(target) && !target.some((v) => String(v) === actualStr);
    case "contains":
      return actualStr.includes(String(target));
    case "starts_with":
      return actualStr.startsWith(String(target));
    case "ends_with":
      return actualStr.endsWith(String(target));
    default:
      return false;
  }
}

/**
 * Evaluate a boolean snapshot entry locally:
 *   1. Disabled flag -> defaultValue (or the fallback)
 *   2. Overrides (highest priority first) naming targetingKey/userId/email/canaryTarget
 *   3. Targeting rules (conditions, then an optional rolloutPercentage)
 *   4. defaultValue (or the fallback)
 */
export function evaluateFlaggrBooleanLocally(
  flag: FlaggrFlag | null | undefined,
  evalCtx: FlaggrEvalContext,
  fallback = false,
): boolean {
  if (!flag || typeof flag !== "object") return fallback;
  const defaultVal = typeof flag.defaultValue === "boolean" ? flag.defaultValue : fallback;
  if (flag.enabled === false) return defaultVal;

  const ids = new Set(
    [evalCtx.targetingKey, evalCtx.userId, evalCtx.email, evalCtx.canaryTarget].filter(
      (v): v is string => typeof v === "string" && v.length > 0,
    ),
  );

  if (Array.isArray(flag.overrides) && flag.overrides.length > 0 && ids.size > 0) {
    const sorted = flag.overrides
      .slice()
      .sort((a, b) => (Number(b?.priority) || 0) - (Number(a?.priority) || 0));
    for (const ov of sorted) {
      if (!ov || !Array.isArray(ov.identifiers)) continue;
      if (ov.identifiers.some((id) => ids.has(String(id)))) {
        if (typeof ov.value === "boolean") return ov.value;
      }
    }
  }

  if (Array.isArray(flag.targeting)) {
    for (const rule of flag.targeting) {
      if (!rule || typeof rule !== "object") continue;
      const conds = Array.isArray(rule.conditions) ? rule.conditions : [];
      const op = rule.conditionOperator === "or" ? "or" : "and";
      const matched =
        conds.length === 0
          ? true
          : op === "or"
            ? conds.some((c) => matchTargetingCondition(c, evalCtx))
            : conds.every((c) => matchTargetingCondition(c, evalCtx));
      if (!matched) continue;
      if (typeof rule.rolloutPercentage === "number" && rule.rolloutPercentage < 100) {
        if (rule.rolloutPercentage <= 0) continue;
        const bucket = rolloutBucket(`${flag.key}:${evalCtx.targetingKey ?? ""}`);
        if (bucket >= rule.rolloutPercentage) continue;
      }
      if (typeof rule.value === "boolean") return rule.value;
    }
  }

  return defaultVal;
}

// ---------------------------------------------------------------------------
// The snapshot client
// ---------------------------------------------------------------------------

interface Flight {
  promise: Promise<FlaggrSnapshot | null>;
  /** Until when this fetch holds the slot (see flaggrRefreshLockMs). */
  lockUntil: number;
}

interface ClientState {
  cache: Map<string, FlaggrSnapshot>;
  inflight: Map<string, Flight>;
  /** 404/405/unreadable body: the endpoint is not there; skip it for MAX_STALE. */
  unsupportedAt: Map<string, number>;
  /** Last timeout, network error or bad status: skip fetching for the cooldown. */
  failedAt: Map<string, number>;
}

const state: ClientState = {
  cache: new Map(),
  inflight: new Map(),
  unsupportedAt: new Map(),
  failedAt: new Map(),
};

/** Test hook: forget every snapshot, flight and failure. */
export function resetFlaggrSnapshotCache(): void {
  state.cache.clear();
  state.inflight.clear();
  state.unsupportedAt.clear();
  state.failedAt.clear();
}

export interface GetFlaggrSnapshotOptions {
  config: FlaggrConfig | null;
  /** The middleware event's waitUntil, for refreshes that outlive the request. */
  waitUntil?: (promise: Promise<unknown>) => void;
  now?: number;
  ttlMs?: number;
  coldStartWaitMs?: number;
  timeoutMs?: number;
}

function snapshotKey(config: FlaggrConfig): string {
  return `${config.apiUrl}|${config.serviceId}|${config.environment}`;
}

/** The fetch in flight for `key`, unless it has outlived its slot. */
function liveFlight(key: string, now: number): Flight | null {
  const flight = state.inflight.get(key);
  return flight && flight.lockUntil > now ? flight : null;
}

/** Release a response's connection without reading it (the worker does the same). */
function discardBody(resp: Response): void {
  try {
    const body = resp.body as { cancel?: () => Promise<unknown> } | null | undefined;
    if (body && typeof body.cancel === "function") void body.cancel().catch(() => undefined);
  } catch {
    // Nothing to release.
  }
}

function startFetch(
  config: FlaggrConfig,
  key: string,
  previous: FlaggrSnapshot | null,
  timeoutMs: number,
  now: number,
): Promise<FlaggrSnapshot | null> {
  const existing = liveFlight(key, now);
  if (existing) return existing.promise;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.apiKey}`,
    Accept: "application/json",
  };
  if (previous?.etag) headers["If-None-Match"] = previous.etag;
  const url = `${config.apiUrl}/api/sdk/v1/flags?serviceId=${encodeURIComponent(
    config.serviceId,
  )}&environment=${encodeURIComponent(config.environment)}`;

  // In the slot before the fetch starts, so a fetch that fails at once (even
  // synchronously) still clears it in `finally`.
  const flight: Flight = { promise: Promise.resolve(null), lockUntil: now + flaggrRefreshLockMs(timeoutMs) };
  state.inflight.set(key, flight);
  flight.promise = (async (): Promise<FlaggrSnapshot | null> => {
    try {
      const resp = await fetch(url, {
        method: "GET",
        headers,
        signal:
          typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
            ? AbortSignal.timeout(timeoutMs)
            : undefined,
      });
      if (resp.status === 404 || resp.status === 405) {
        discardBody(resp);
        state.unsupportedAt.set(key, Date.now());
        return null;
      }
      if (resp.status === 304 && previous) {
        discardBody(resp);
        const refreshed = { ...previous, fetchedAt: Date.now() };
        state.cache.set(key, refreshed);
        state.failedAt.delete(key);
        return refreshed;
      }
      if (!resp.ok) {
        discardBody(resp);
        state.failedAt.set(key, Date.now());
        return null;
      }
      const data = (await resp.json()) as { flags?: unknown } | null;
      if (!data || !Array.isArray(data.flags)) {
        state.unsupportedAt.set(key, Date.now());
        return null;
      }
      const byKey: Record<string, FlaggrFlag> = {};
      for (const f of data.flags as FlaggrFlag[]) {
        if (f && typeof f.key === "string") byKey[f.key] = f;
      }
      const entry: FlaggrSnapshot = {
        flags: byKey,
        etag: typeof resp.headers?.get === "function" ? resp.headers.get("etag") : null,
        fetchedAt: Date.now(),
      };
      state.cache.set(key, entry);
      state.failedAt.delete(key);
      return entry;
    } catch {
      state.failedAt.set(key, Date.now());
      return null;
    } finally {
      // A newer fetch may have taken the slot after this one outlived it.
      if (state.inflight.get(key) === flight) state.inflight.delete(key);
    }
  })();
  return flight.promise;
}

function keepAlive(waitUntil: GetFlaggrSnapshotOptions["waitUntil"], flight: Promise<unknown>) {
  if (typeof waitUntil !== "function") return;
  try {
    waitUntil(flight.catch(() => null));
  } catch {
    // A refresh that cannot be kept alive simply finishes or is dropped.
  }
}

/** Resolve to `flight`, or to undefined once `ms` have passed. */
function within<T>(flight: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    flight.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(undefined);
      },
    );
  });
}

/**
 * The service's flag snapshot, or null when Flaggr is unconfigured or has
 * nothing usable. Never throws.
 *
 * - fresh (younger than the TTL): returned at once, no fetch.
 * - stale (up to 5 min): returned at once; one refresh starts in the
 *   background (kept alive with waitUntil).
 * - none usable: waits up to the cold-start wait for the one shared fetch,
 *   then gives up for this request (the fetch carries on in the background).
 * - after a failed fetch, no new fetch for the error cooldown; after a
 *   404/405 or an unreadable body, none for 5 min.
 */
export async function getFlaggrSnapshot(options: GetFlaggrSnapshotOptions): Promise<FlaggrSnapshot | null> {
  try {
    const { config } = options;
    if (!config) return null;
    const now = options.now ?? Date.now();
    const ttlMs = options.ttlMs ?? FLAGGR_SNAPSHOT_TTL_MS;
    const key = snapshotKey(config);

    const unsupportedAt = state.unsupportedAt.get(key);
    if (unsupportedAt !== undefined && now - unsupportedAt < FLAGGR_SNAPSHOT_MAX_STALE_MS) return null;

    const cached = state.cache.get(key) ?? null;
    if (cached && now - cached.fetchedAt < ttlMs) return cached;
    const usable = cached && now - cached.fetchedAt < FLAGGR_SNAPSHOT_MAX_STALE_MS ? cached : null;

    const failedAt = state.failedAt.get(key);
    if (failedAt !== undefined && now - failedAt < FLAGGR_ERROR_COOLDOWN_MS && !liveFlight(key, now)) {
      return usable;
    }

    const flight = startFetch(config, key, cached, options.timeoutMs ?? FLAGGR_FETCH_TIMEOUT_MS, now);
    if (usable) {
      keepAlive(options.waitUntil, flight);
      return usable;
    }

    const loaded = await within(flight, options.coldStartWaitMs ?? FLAGGR_COLD_START_WAIT_MS);
    if (loaded === undefined) {
      keepAlive(options.waitUntil, flight);
      return null;
    }
    return loaded;
  } catch {
    return null;
  }
}
