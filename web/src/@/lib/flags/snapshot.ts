import type { FlaggrFlag } from "./evaluate";

/**
 * The flags of the site's Flaggr service, read as one snapshot from `/api/sdk/v1/flags` and
 * held in memory, so a page view never waits on Flaggr once a snapshot is held.
 *
 * It fails closed: no key, no service id, no answer, or an answer too old to trust is no
 * snapshot, and every flag then reads as its safe value (./read.ts).
 */

/** A snapshot is used as is for this long, then refreshed behind the next request. */
const FRESH_MS = 15_000;
/**
 * Past this age it is no longer trusted: a request waits for a new one, or gets `false`.
 * AGENTS.md caps it at 30 s, so that turning the flag off reaches every visitor that soon.
 */
const MAX_STALE_MS = 30_000;
/** The most a request waits on Flaggr, on the first read of a new instance, unless it says more. */
const WAIT_MS = 500;
/** A slower answer than that is still read, for the requests that follow. */
const TIMEOUT_MS = 2_000;
/** After a failed read nobody waits again for this long. */
const RETRY_AFTER_MS = 15_000;
/** A read that has not settled by now never will: the next request may start another. */
const GIVE_UP_AFTER_MS = 5_000;

type Snapshot = { flags: Map<string, FlaggrFlag>; etag: string | null; at: number };

let snapshot: Snapshot | null = null;
let refreshing: { read: Promise<Snapshot | null>; since: number } | null = null;
let failedAt = -Infinity;
let keepFreshTimer: ReturnType<typeof setInterval> | null = null;

const said = new Set<string>();

/**
 * One line in the server log, once per running instance, for a flag that is off because
 * something is missing: with nothing said, that looks the same as a flag nobody turned on.
 */
export function sayOnce(line: string): void {
  if (said.has(line)) return;
  said.add(line);
  console.warn(`[flags] ${line}`);
}

/** For tests: forget everything held in memory. */
export function resetFlaggrSnapshot(): void {
  if (keepFreshTimer) {
    clearInterval(keepFreshTimer);
    keepFreshTimer = null;
  }
  said.clear();
  snapshot = null;
  refreshing = null;
  failedAt = -Infinity;
}

function isStandaloneNodeProduction(): boolean {
  return (
    process.env.NODE_ENV === "production" &&
    process.env.VERCEL !== "1" &&
    process.env.NEXT_RUNTIME !== "edge"
  );
}

function startBackgroundRefresh(
  config: NonNullable<ReturnType<typeof flaggrConfig>>,
  now: number,
): Promise<Snapshot | null> {
  if (!refreshing || now - refreshing.since >= GIVE_UP_AFTER_MS) {
    const started = { read: fetchSnapshot(config), since: now };
    refreshing = started;
    void started.read.finally(() => {
      if (refreshing === started) refreshing = null;
    });
  }
  return refreshing.read;
}

/**
 * On long-lived standalone Node servers (DeepHost on Omega VKE), keep the
 * Flaggr snapshot warm in the background with conditional If-None-Match 304
 * checks so no visitor blocks on a 150-500ms Flaggr RTT after idle periods.
 * Inert on Vercel serverless/Edge Runtime and in test/dev environments.
 */
function ensureStandaloneKeepFresh(): void {
  if (keepFreshTimer !== null || !isStandaloneNodeProduction()) return;
  const timer = setInterval(() => {
    const cfg = flaggrConfig();
    if (!cfg) return;
    const now = Date.now();
    const age = snapshot ? now - snapshot.at : Infinity;
    if (age >= FRESH_MS && now - failedAt >= RETRY_AFTER_MS) {
      void startBackgroundRefresh(cfg, now);
    }
  }, FRESH_MS);
  if (typeof timer.unref === "function") timer.unref();
  keepFreshTimer = timer;
}

/** Frees the connection of a response whose body nobody reads. */
function discard(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

/** A set value with its spaces gone, or undefined: an empty variable is one that is not set. */
function set(value: string | undefined): string | undefined {
  const text = value?.trim();
  return text === "" ? undefined : text;
}

function flaggrConfig() {
  const apiKey = set(process.env.FLAGGR_API_KEY);
  const serviceId = set(process.env.FLAGGR_SERVICE_ID);
  if (!apiKey || !serviceId) return null;
  return {
    apiKey,
    serviceId,
    apiUrl: (set(process.env.FLAGGR_API_URL) ?? "https://flaggr.dev").replace(/\/+$/, ""),
    environment: set(process.env.FLAGGR_ENVIRONMENT) ?? "production",
  };
}

async function fetchSnapshot(
  config: NonNullable<ReturnType<typeof flaggrConfig>>,
): Promise<Snapshot | null> {
  try {
    const query = new URLSearchParams({
      serviceId: config.serviceId,
      environment: config.environment,
    });
    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.apiKey}`,
      Accept: "application/json",
    };
    if (snapshot?.etag) headers["If-None-Match"] = snapshot.etag;
    const response = await fetch(`${config.apiUrl}/api/sdk/v1/flags?${query.toString()}`, {
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 304 && snapshot) {
      discard(response);
      snapshot = { ...snapshot, at: Date.now() };
      return snapshot;
    }
    if (!response.ok) {
      discard(response);
      throw new Error(`Flaggr answered ${response.status}`);
    }
    const body = (await response.json()) as { flags?: FlaggrFlag[] };
    if (!Array.isArray(body.flags)) throw new Error("Flaggr sent no flags");
    snapshot = {
      flags: new Map(body.flags.map((flag) => [flag.key, flag])),
      etag: response.headers.get("etag"),
      at: Date.now(),
    };
    return snapshot;
  } catch (error) {
    failedAt = Date.now();
    console.warn("[flags] read failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Whether this deployment has what it needs to ask Flaggr. Says nothing of the answer. */
export function flaggrIsConfigured(): boolean {
  return flaggrConfig() !== null;
}

/** Settles with the work, or after `ms` if that comes first. */
async function atMost(ms: number, work: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise((done) => (timer = setTimeout(done, ms)))]);
  clearTimeout(timer);
}

/**
 * The flags by key, or null when there is no answer to trust. `defer` keeps a background
 * refresh alive after the response (the middleware passes `event.waitUntil`).
 */
export async function flagSnapshot(
  defer?: (work: Promise<unknown>) => void,
  waitMs = WAIT_MS,
): Promise<ReadonlyMap<string, FlaggrFlag> | null> {
  const config = flaggrConfig();
  if (!config) {
    if (process.env.NODE_ENV === "production") {
      sayOnce("FLAGGR_API_KEY or FLAGGR_SERVICE_ID is not set, so every flag is at its fallback");
    }
    return null;
  }

  ensureStandaloneKeepFresh();

  const now = Date.now();
  const age = snapshot ? now - snapshot.at : Infinity;
  if (age >= FRESH_MS && now - failedAt >= RETRY_AFTER_MS) {
    const pending = startBackgroundRefresh(config, now);
    defer?.(pending);
    if (age >= MAX_STALE_MS) await atMost(waitMs, pending);
  }
  if (!snapshot || Date.now() - snapshot.at >= MAX_STALE_MS) return null;
  return snapshot.flags;
}
