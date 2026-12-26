// Is this sign-in the middle of an OAuth authorisation?
//
// It matters because the two journeys feel completely different. Someone who
// clicked "sign in" on the site is browsing. Someone who arrived here from
// /oauth/authorize clicked "connect" in Claude or ChatGPT, watched a browser
// window open by itself, and landed on a page that — without this — says
// "Sign in to access advanced features and insights" and gives them no reason
// to believe they are in the right place.
//
// Matched on the PATH only, and deliberately not on anything inside the
// query. The client_id there is attacker-supplied, and a sign-in page is the
// last place to render an unvalidated name: the consent screen shows the
// real, server-validated client on the very next step.
export function isOAuthCallback(callbackUrl: string): boolean {
  if (!callbackUrl.startsWith("/oauth/authorize")) return false;
  const next = callbackUrl.charAt("/oauth/authorize".length);
  return next === "" || next === "?";
}
