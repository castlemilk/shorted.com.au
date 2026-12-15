import {
  routeGroupFromPath,
  sendFlaggrConversion,
  sendFlaggrEvent,
  sendFunnelBeacon,
  sendGaEvent,
} from "./analytics-events";

export type SignupMethod = "email" | "google";
export type SignupSurface = "/signup" | "/signin";

export interface SignupCompleteOptions {
  surface?: SignupSurface;
  callbackUrl?: string | null;
}

/** Only called for a new account after a usable Shorted session is confirmed. */
export function trackSignupComplete(
  method: SignupMethod,
  options?: SignupCompleteOptions,
): void {
  if (method !== "email" && method !== "google") return;
  const surface: SignupSurface =
    options?.surface === "/signin" ? "/signin" : "/signup";
  // Fixed location and origin-only referrer: never send auth callback URLs,
  // names, emails, Firebase IDs, credentials or provider tokens.
  let referrerOrigin = "";
  try {
    referrerOrigin = new URL(document.referrer).origin;
  } catch {
    // Empty/unparseable referrers have no useful attribution.
  }
  const entryRouteGroup = options?.callbackUrl
    ? routeGroupFromPath(options.callbackUrl)
    : undefined;
  sendGaEvent("sign_up", {
    method,
    surface,
    page_location: `https://shorted.com.au${surface}`,
    page_referrer: referrerOrigin,
    ...(entryRouteGroup ? { entry_route_group: entryRouteGroup } : {}),
  });
  sendFlaggrEvent("sign_up", {
    method,
    surface,
    ...(entryRouteGroup ? { entry_route_group: entryRouteGroup } : {}),
  });
  sendFlaggrConversion("sign_up");
  sendFunnelBeacon({
    event_name: "sign_up",
    source: method,
    surface: entryRouteGroup ?? surface,
  });
}
