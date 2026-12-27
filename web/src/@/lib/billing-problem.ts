/**
 * Why a checkout or the billing page did not open, for the person it happened to. The routes
 * answer in words meant for whoever runs them ("Premium pricing is not configured",
 * "checkout_refused"); those stay in the server's log.
 */

const HELP = "Try again in a moment. If it keeps happening, email support@shorted.com.au.";

/** Why a checkout or the billing page did not open. */
export function billingProblem(error: string, asked: "checkout" | "billing"): string {
  if (/signed in/i.test(error)) return "You are signed out. Sign in, then try again.";
  if (/rate limit exceeded/i.test(error)) return "That was a few tries in a row. Wait a minute, then try again.";
  if (asked === "checkout") return `The checkout did not open, and nothing was charged. ${HELP}`;
  if (/no subscription found/i.test(error)) {
    return "We found no subscription on this account. If you pay under another email address, sign in with that one.";
  }
  return `Your billing page did not open. Your plan has not changed. ${HELP}`;
}

/** A refused checkout (409) comes with a sentence written for the customer, beside its code. */
export const checkoutProblem = (status: number, answer: { error?: string; message?: string }) =>
  status === 409 && answer.message ? answer.message : billingProblem(answer.error ?? "", "checkout");
