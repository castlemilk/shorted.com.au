/**
 * The limits this app publishes, as numbers, in ONE place.
 *
 * Every page that states a limit reads it from here: the plan lists
 * (`config/pricing.ts`), the API Access purchase card, the rate-limit tables on
 * /docs/api and in the key manager, and the roadmap. None of them is enforced
 * here. Each number restates a constant the backend enforces, and
 * `components/__tests__/api-key-manager-quota-contract.test.ts` parses those Go
 * files and fails when a number here differs:
 *
 * - API and browser rate limits: `DefaultConfig` in
 *   services/pkg/ratelimit/config.go
 * - AI chat sends: `defaultConfig` in services/chat-service/config.go
 * - active alert monitors: `MaxActiveAlertMonitors` in
 *   services/shorts/internal/store/shorts/store.go
 *
 * A purchase card once said "10,000 requests per day" for a plan that is
 * enforced at 10,000 a MONTH. Change a limit in the Go file and here in the
 * same commit, and never write one as a literal in a page.
 *
 * Deliberately dependency-free so client components can import it.
 */

export interface RequestLimits {
  /** Requests in one minute. 0 means no limit. */
  perMinute: number;
  /** Requests in one month. 0 means no limit. */
  perMonth: number;
}

/** Programmatic access with an API token, by rate-limit tier. */
export const API_RATE_LIMITS = {
  anonymous: { perMinute: 30, perMonth: 500 },
  free: { perMinute: 60, perMonth: 1000 },
  // Premium is sold without the API Access plan: its tokens get the free limits.
  premium: { perMinute: 60, perMonth: 1000 },
  apiAccess: { perMinute: 120, perMonth: 10000 },
  enterprise: { perMinute: 300, perMonth: 50000 },
} as const satisfies Record<string, RequestLimits>;

/** Signed-in use of shorted.com.au, by rate-limit tier. 0 means no limit. */
export const BROWSER_RATE_LIMITS = {
  anonymous: { perMinute: 60, perMonth: 5000 },
  free: { perMinute: 120, perMonth: 10000 },
  premium: { perMinute: 0, perMonth: 0 },
  apiAccess: { perMinute: 0, perMonth: 0 },
} as const satisfies Record<string, RequestLimits>;

/** AI chat messages one Premium account may send. Both windows are rolling. */
export const CHAT_MESSAGE_LIMITS = {
  /** In any 24 hours. */
  perDay: 40,
  /** In any 30 days. */
  perThirtyDays: 600,
} as const;

/** Active alert monitors one account may hold. Paused monitors do not count. */
export const MAX_ACTIVE_ALERT_MONITORS = 50;

/** A count as the pages print it: 10000 -> "10,000". */
export function formatCount(value: number): string {
  return value.toLocaleString("en-AU");
}

/** A limit as a table cell: "Unlimited" for the 0 sentinel. */
export function formatLimit(value: number): string {
  return value === 0 ? "Unlimited" : formatCount(value);
}

/** "120 requests a minute, 10,000 a month". */
export function requestLimitsPhrase(limits: RequestLimits): string {
  return `${formatCount(limits.perMinute)} requests a minute, ${formatCount(limits.perMonth)} a month`;
}
