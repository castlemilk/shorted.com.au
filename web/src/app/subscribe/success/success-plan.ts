import type { PlanKey } from "~/@/config/pricing";

/** The plans checkout sells. */
export type PaidPlanKey = Exclude<PlanKey, "free">;

/** Where someone signed out goes to see their plan. */
export const SIGN_IN_FOR_PLAN = "/signin?callbackUrl=%2Fpricing";

/**
 * Which plan the success page describes, and whether the account is known to
 * hold it.
 *
 * `confirmed` is true only when the account's own subscription, read on the
 * server, says so. Otherwise the plan is the `tier` the checkout put in the
 * return address, which anyone can type: it chooses which list is shown and
 * nothing else, and the page then says the payment is still being confirmed.
 * Nothing here grants access. Every paid feature checks the subscription
 * itself.
 */
export interface SuccessPlan {
  plan: PaidPlanKey;
  confirmed: boolean;
}

/** The part of the subscription lookup the page needs. */
export interface SubscriptionSnapshot {
  tier: string;
  hasActiveSubscription: boolean;
}

function planOfTier(tier: unknown): PaidPlanKey | null {
  if (tier === "premium" || tier === "pro") return "premium";
  if (tier === "api_access") return "apiAccess";
  return null;
}

/**
 * The plan to describe. An entitled subscription wins over the address, so a
 * subscriber never sees another plan's list because of a hand-edited link. A
 * subscription that is not yet entitled (Stripe's webhook can land after the
 * redirect) falls back to the address. Anything else is null, and the page
 * then lists nothing.
 */
export function resolveSuccessPlan(
  subscription: SubscriptionSnapshot | null,
  tierParam: unknown,
): SuccessPlan | null {
  if (subscription?.hasActiveSubscription) {
    const held = planOfTier(subscription.tier);
    if (held) return { plan: held, confirmed: true };
  }
  // A repeated parameter arrives as an array. Only one exact value is read.
  const named = typeof tierParam === "string" ? planOfTier(tierParam) : null;
  return named ? { plan: named, confirmed: false } : null;
}
