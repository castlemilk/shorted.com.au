import { PLANS } from "~/@/config/pricing";
import { getSubscriptionStatus } from "~/app/actions/subscription";
import { auth } from "~/server/auth";
import type { PaidPlanKey, SuccessPlan } from "./success-plan";

/** What the success page reads and says, for both looks. */

/** Lines that say what the plan adds. "Everything in Free" is not one. */
export function planLines(plan: PaidPlanKey): readonly string[] {
  return PLANS[plan].features.filter((line) => line !== "Everything in Free");
}

/** The account's subscription, or null when it cannot be read. Never throws. */
export async function readSubscription() {
  try {
    const subscription = await getSubscriptionStatus();
    return subscription.lookupFailed ? null : subscription;
  } catch {
    return null;
  }
}

/**
 * False only for a visitor known to be signed out. There is then no account to speak of, and
 * the address, which anyone can open, is no reason to say that something was bought.
 */
export async function readSignedIn(): Promise<boolean> {
  try {
    return Boolean((await auth())?.user?.id);
  } catch {
    return true;
  }
}

export function heading(
  success: SuccessPlan | null,
  signedIn: boolean,
): { title: string; description: string } {
  if (!signedIn) {
    return {
      title: "Sign in to see your plan",
      description:
        "You are signed out. If you have just paid, sign in with the account you used. Your plan switches on when Stripe confirms the payment.",
    };
  }
  if (!success) {
    return {
      title: "Checkout complete",
      description:
        "Your plan switches on when Stripe confirms the payment. Reload this page to see it.",
    };
  }
  const name = PLANS[success.plan].name;
  if (success.confirmed) {
    return {
      title: `${name} is active`,
      description: `Your Shorted ${name} subscription is active.`,
    };
  }
  return {
    title: `Thanks for subscribing to ${name}`,
    description: `Stripe is confirming your payment. ${name} switches on when it does. Reload this page if a feature still asks you to upgrade.`,
  };
}

export function pickParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function safeReturnHref(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.length > 240 ||
    /[\r\n\\]/.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}
