/**
 * Reads one Flaggr boolean at the edge, the way `services/edge-worker/web-origin-router.js`
 * does: the service's flags are fetched as one snapshot from `/api/sdk/v1/flags`, held in
 * memory, and evaluated here, so a page view never waits on Flaggr once a snapshot is held.
 *
 * It fails closed. No key, no service id, no snapshot, an unknown flag, a flag of another
 * type or a rule it cannot evaluate all mean `false`.
 *
 * The rules follow `@flaggr/evaluator` (skunkworq/flaggr `packages/evaluator`): disabled,
 * then overrides, then targeting rules, then the default. Differences, both on purpose: an
 * override matches the visitor's user id OR email, as the origin router does, and a rule
 * that needs something not implemented here (a schedule, a cohort, a regex, a date) is
 * skipped, which can only leave the uplift off.
 */

export interface FlaggrCondition {
  property?: string;
  operator?: string;
  value?: unknown;
}

export interface FlaggrRule {
  conditions?: FlaggrCondition[] | null;
  conditionOperator?: string;
  groups?: ({ conditions?: FlaggrCondition[] | null } | null)[] | null;
  groupOperator?: string;
  value?: unknown;
  rolloutPercentage?: number | null;
  schedule?: unknown;
}

export interface FlaggrFlag {
  key: string;
  enabled?: boolean;
  defaultValue?: unknown;
  targeting?: (FlaggrRule | null)[] | null;
  overrides?:
    | ({ identifiers?: unknown; value?: unknown; priority?: number } | null)[]
    | null;
}

export interface FlagIdentity {
  userId?: string;
  email?: string;
}

const SUPPORTED_OPERATORS = new Set([
  "equals",
  "not_equals",
  "in",
  "not_in",
  "contains",
  "starts_with",
  "ends_with",
]);

function matches(condition: FlaggrCondition, attributes: Record<string, string>): boolean {
  const actual = attributes[condition.property ?? ""];
  const expected = condition.value;
  const list = Array.isArray(expected) ? expected.map(String) : [];
  switch (condition.operator) {
    case "equals":
      return actual !== undefined && actual === String(expected);
    case "not_equals":
      return actual !== String(expected);
    case "in":
      return actual !== undefined && list.includes(actual);
    case "not_in":
      return actual !== undefined && Array.isArray(expected) && !list.includes(actual);
    case "contains":
      return typeof expected === "string" && !!actual?.includes(expected);
    case "starts_with":
      return typeof expected === "string" && !!actual?.startsWith(expected);
    case "ends_with":
      return typeof expected === "string" && !!actual?.endsWith(expected);
    default:
      return false;
  }
}

/** Flaggr's own hash, so a share of users is the same share everywhere it is evaluated. */
function flaggrHash(input: string): number {
  let hash = 0;
  for (const char of input) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) | 0;
  return Math.abs(hash);
}

function ruleMatches(rule: FlaggrRule, attributes: Record<string, string>): boolean {
  const groups = Array.isArray(rule.groups) ? rule.groups : [];
  const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
  const all = [...conditions, ...groups.flatMap((group) => group?.conditions ?? [])];
  if (rule.schedule || all.some(({ operator }) => !SUPPORTED_OPERATORS.has(operator ?? ""))) {
    return false;
  }
  if (groups.length > 0) {
    const met = (group: (typeof groups)[number]) => {
      const inner = group?.conditions ?? [];
      return inner.length > 0 && inner.every((condition) => matches(condition, attributes));
    };
    return rule.groupOperator === "and" ? groups.every(met) : groups.some(met);
  }
  // A rule with no conditions is Flaggr's way of saying "everyone".
  if (conditions.length === 0) return true;
  return rule.conditionOperator === "or"
    ? conditions.some((condition) => matches(condition, attributes))
    : conditions.every((condition) => matches(condition, attributes));
}

export function evaluateBooleanFlag(
  flag: FlaggrFlag | undefined,
  identity: FlagIdentity,
): boolean {
  if (!flag) return false;
  const fallback = flag.defaultValue === true;
  if (flag.enabled !== true) return fallback;

  const ids = [identity.userId, identity.email].filter((id): id is string => !!id);
  const overrides = [...(flag.overrides ?? [])].sort(
    (a, b) => (b?.priority ?? 0) - (a?.priority ?? 0),
  );
  for (const override of overrides) {
    const identifiers = override?.identifiers;
    if (Array.isArray(identifiers) && ids.some((id) => identifiers.includes(id))) {
      return override?.value === true;
    }
  }

  const targetingKey = identity.userId ?? identity.email;
  const attributes: Record<string, string> = {};
  if (targetingKey) attributes.targetingKey = targetingKey;
  if (identity.userId) attributes.userId = identity.userId;
  if (identity.email) attributes.email = identity.email;
  for (const rule of flag.targeting ?? []) {
    if (!rule || !ruleMatches(rule, attributes)) continue;
    const share = rule.rolloutPercentage;
    if (typeof share === "number" && share < 100) {
      // Signed-out visitors have no key, so a share of users never includes them.
      if (!targetingKey) continue;
      if (flaggrHash(`${flag.key}:rollout:${targetingKey}`) % 100 >= share) continue;
    }
    return rule.value == null ? fallback : rule.value === true;
  }
  return fallback;
}

// ---------------------------------------------------------------------------
// The snapshot
// ---------------------------------------------------------------------------

/** A snapshot is used as is for this long, then refreshed behind the next request. */
const FRESH_MS = 15_000;
/**
 * Past this age it is no longer trusted: a request waits for a new one, or gets `false`.
 * AGENTS.md caps it at 30 s, so that turning the flag off reaches every visitor that soon.
 */
const MAX_STALE_MS = 30_000;
/** The most a request can wait on Flaggr, on the first read of a new instance. */
const TIMEOUT_MS = 500;
/** After a failed read nobody waits again for this long. */
const RETRY_AFTER_MS = 15_000;
/** A read that has not settled by now never will: the next request may start another. */
const GIVE_UP_AFTER_MS = 5_000;

type Snapshot = { flags: Map<string, FlaggrFlag>; etag: string | null; at: number };

let snapshot: Snapshot | null = null;
let refreshing: { read: Promise<Snapshot | null>; since: number } | null = null;
let failedAt = -Infinity;

/** For tests: forget everything held in memory. */
export function resetFlaggrSnapshot(): void {
  snapshot = null;
  refreshing = null;
  failedAt = -Infinity;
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
    console.warn("[uplift] flag read failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Whether `key` is on for this visitor. `defer` keeps a background refresh alive after the
 * response (the middleware passes `event.waitUntil`).
 */
export async function readBooleanFlag(
  key: string,
  identity: FlagIdentity,
  defer?: (work: Promise<unknown>) => void,
): Promise<boolean> {
  const config = flaggrConfig();
  if (!config) return false;

  const now = Date.now();
  const age = snapshot ? now - snapshot.at : Infinity;
  if (age >= FRESH_MS && now - failedAt >= RETRY_AFTER_MS) {
    if (!refreshing || now - refreshing.since >= GIVE_UP_AFTER_MS) {
      const started = { read: fetchSnapshot(config), since: now };
      refreshing = started;
      void started.read.finally(() => {
        if (refreshing === started) refreshing = null;
      });
    }
    if (age < MAX_STALE_MS) defer?.(refreshing.read);
    else await refreshing.read;
  }
  if (!snapshot || Date.now() - snapshot.at >= MAX_STALE_MS) return false;
  return evaluateBooleanFlag(snapshot.flags.get(key), identity);
}
