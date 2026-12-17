/**
 * Single source of truth for Shorted's plans and prices.
 *
 * Everything that states or checks a price derives from this file:
 * - checkout validation (`lib/stripe-plans.ts` rejects a Stripe price whose
 *   unit amount / currency / interval does not match `amountCents` here),
 * - the subscription tier table (`lib/stripe.ts`),
 * - every displayed price (/pricing, /about, /docs/api, /roadmap, upsells).
 *
 * To change a price: create the new Stripe price, point the matching
 * STRIPE_*_PRICE_ID env at it, and change `amountCents` here in the same
 * release. Checkout fails closed ("pricing is misconfigured") while the two
 * disagree, so the site can never advertise one price and charge another.
 *
 * Deliberately dependency-free so client components can import it without
 * pulling the Stripe SDK into the bundle.
 */

import {
  API_RATE_LIMITS,
  BROWSER_RATE_LIMITS,
  CHAT_MESSAGE_LIMITS,
  MAX_ACTIVE_ALERT_MONITORS,
  formatCount,
  requestLimitsPhrase,
} from "./plan-limits";

export const PRICING_CURRENCY = "aud" as const;
export const PRICING_INTERVAL = "month" as const;
export const PRICING_ANNUAL_INTERVAL = "year" as const;
export type BillingInterval = typeof PRICING_INTERVAL | typeof PRICING_ANNUAL_INTERVAL;

/**
 * What each plan includes, as the customer reads it.
 *
 * EVERY LINE HERE IS A CLAIM THE CODE MUST KEEP. A line names something a
 * subscriber can use today and, where there is a limit, states the enforced
 * number from `./plan-limits` (held to the backend by the quota contract
 * test). Premium once listed a "Market Pulse dashboard" that was a placeholder
 * page, "Advanced dashboard widgets" when every widget was free, and "Priority
 * support" with nothing behind it. Do not add a line for a feature that is
 * planned, and do not add one without the code that enforces it:
 *
 * - AI chat is Premium only (`VALID_CHAT_TIERS`, lib/chat-server-guards.ts),
 *   with the send limits of services/chat-service/config.go.
 * - Alerts are Premium only (`requirePremium`, alerts_core.go in the shorts
 *   API): the monitor cap is `MaxActiveAlertMonitors`, the conditions and
 *   cadences are the enums of alerts.proto, and the MCP alert tools share the
 *   same rule (internal/mcp/alerts_write.go).
 * - Every paid plan browses without a per-account request limit and may create
 *   API tokens (`APITokenTier`, services/pkg/subscription). Premium tokens get
 *   the free API limits; API Access tokens get the higher ones
 *   (services/pkg/ratelimit/config.go).
 * - The evidence export is gated in
 *   components/industry/industry-channel-dashboards.tsx.
 * - API Access carries no AI chat and no alerts (`PremiumFeatureTier`).
 *
 * `config/__tests__/pricing.test.ts` refuses the three removed items anywhere
 * in the app's source.
 */
export const PLANS = {
  free: {
    name: "Free",
    amountCents: 0,
    annualAmountCents: 0,
    tagline:
      "Short positions, charts, industry heatmaps and reports for every ASX stock.",
    features: [
      "Short position data for every ASX stock, from ASIC's daily reports",
      "Stock pages and charts",
      "Weekly, monthly and yearly reports",
      "Custom dashboards and portfolio tracking with a free account",
    ],
  },
  premium: {
    name: "Premium",
    amountCents: 400,
    annualAmountCents: 3600,
    tagline: "AI chat and short-interest alerts by email.",
    features: [
      "Everything in Free",
      `AI chat: up to ${formatCount(CHAT_MESSAGE_LIMITS.perDay)} messages in any 24 hours and ${formatCount(CHAT_MESSAGE_LIMITS.perThirtyDays)} in any 30 days`,
      `Short-interest alerts by email: up to ${formatCount(MAX_ACTIVE_ALERT_MONITORS)} active monitors, each on a stock or an industry`,
      "Alert when short interest goes above a level, rises by a set number of points, or a stock enters an industry's top ten, checked daily or weekly",
      "Create and manage your alerts from an AI assistant through the Shorted MCP server",
      `No request limit when you browse signed in (a free account has ${requestLimitsPhrase(BROWSER_RATE_LIMITS.free)})`,
      `API tokens at ${requestLimitsPhrase(API_RATE_LIMITS.premium)}`,
      "CSV export of the evidence tables on Industry Intelligence",
      "Unlimited CSV, JSON and Markdown exports across Screener, Squeeze Radar, Capital Raisings, T+1 Short Flow, Cash Runway, Analyst Tear Sheets, Portfolio Stress-Tester, Divergence Signals, Peak-Short Replay, Strategy Trades and Short-Interest Backtester",
    ],
  },
  apiAccess: {
    name: "API Access",
    amountCents: 2000,
    annualAmountCents: 18000,
    tagline: `API tokens at ${requestLimitsPhrase(API_RATE_LIMITS.apiAccess)}, for developers and quant workflows.`,
    features: [
      `API tokens at ${requestLimitsPhrase(API_RATE_LIMITS.apiAccess)}`,
      "Create tokens yourself on the API docs page",
      "No request limit when you browse signed in",
      "Does not include AI chat or alerts, which are part of Premium",
    ],
  },
} as const;

export type PlanKey = keyof typeof PLANS;

/** Whole-dollar amount when exact, else two decimals: 400 -> "$4", 450 -> "$4.50". */
export function formatPrice(amountCents: number): string {
  const dollars = amountCents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;
}

/** "$4" for a plan. */
export function planPrice(plan: PlanKey): string {
  return formatPrice(PLANS[plan].amountCents);
}

/** "$4/mo" for a plan; "$0" for a free plan. */
export function planPricePerMonth(plan: PlanKey): string {
  const cents = PLANS[plan].amountCents;
  return cents === 0 ? formatPrice(0) : `${formatPrice(cents)}/mo`;
}

/** "$36" billed per year for an annual plan. */
export function planAnnualPrice(plan: PlanKey): string {
  return formatPrice(PLANS[plan].annualAmountCents);
}

/** Discounted effective monthly price when billed annually: 3600 -> "$3". */
export function planAnnualMonthlyPrice(plan: PlanKey): string {
  const annual = PLANS[plan].annualAmountCents;
  if (annual === 0) return formatPrice(0);
  return formatPrice(Math.round(annual / 12));
}

/** Discounted effective monthly display string: "$3/mo". */
export function planAnnualPerMonth(plan: PlanKey): string {
  const annual = PLANS[plan].annualAmountCents;
  return annual === 0 ? formatPrice(0) : `${planAnnualMonthlyPrice(plan)}/mo`;
}

/** Whole-percent savings compared to 12 monthly payments (e.g. 25 for $36 vs $48). */
export function planAnnualSavingsPercent(plan: PlanKey): number {
  const yearlyAtMonthly = PLANS[plan].amountCents * 12;
  const annual = PLANS[plan].annualAmountCents;
  if (yearlyAtMonthly <= 0 || annual <= 0 || annual >= yearlyAtMonthly) return 0;
  return Math.round(((yearlyAtMonthly - annual) / yearlyAtMonthly) * 100);
}

/** Dollar savings per year compared to 12 monthly payments (e.g. "$12"). */
export function planAnnualSavingsAmount(plan: PlanKey): string {
  const yearlyAtMonthly = PLANS[plan].amountCents * 12;
  const annual = PLANS[plan].annualAmountCents;
  return formatPrice(Math.max(0, yearlyAtMonthly - annual));
}
