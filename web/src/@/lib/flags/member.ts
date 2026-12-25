import { auth } from "@/auth";
import { isFlagOn } from "./read";
import type { WebFlagKey } from "./registry";
import { visitorFrom } from "./visitor";

/**
 * Whether a flag is on for whoever is signed in: for a route handler, a server action, or a page
 * that already renders on every request. It reads the session, so in a page that is cached for
 * everyone it would make every visit render. Choose in the middleware there.
 */
export async function isFlagOnForMember(key: WebFlagKey): Promise<boolean> {
  return isFlagOn(key, visitorFrom((await auth())?.user));
}
