/**
 * What went wrong, for the person it happened to. The routes and the authorization server answer
 * in words meant for whoever runs them ("Premium pricing is not configured", "invalid_client");
 * those stay in the server's log.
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

const CONSENT: Record<string, string> = {
  invalid_client:
    "We don’t recognise the application that sent you here. Remove Shorted from it, add it again, then connect.",
  invalid_scope: "The application asked for access that Shorted does not offer.",
  invalid_target: "The application asked for a Shorted service that does not exist. Check the address it connects to.",
  temporarily_unavailable: "We could not check this request just now. Wait a moment, then try again.",
  server_error: "We could not check this request just now. Wait a moment, then try again.",
};

/** Why an application's request for access was turned away, from the OAuth error code. */
export function consentProblem(code: string): string {
  return CONSENT[code] ?? "The application sent a request that is incomplete or out of date.";
}
