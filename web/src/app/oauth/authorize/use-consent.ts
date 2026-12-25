"use client";

import { useState } from "react";
import {
  approveAuthorization,
  denyAuthorization,
  type AuthorizationRequest,
} from "./actions";

/**
 * How long the approval screen is held before handing the browser back.
 *
 * Without a pause the redirect fires within a frame and the confirmation is
 * never seen — the user goes from "Approve" to their app with no acknowledgement
 * that anything happened, which is exactly when people wonder whether it
 * worked. A beat and a half is long enough to read "Access approved" and short
 * enough that nobody experiences it as latency.
 *
 * The code is already issued by this point, so the wait costs nothing but the
 * wait itself. Cancelling gets a shorter one: there is less to read, and
 * lingering on a refusal is just friction.
 */
const HANDOFF_PAUSE_MS = { approve: 1500, deny: 700 };

/** The decision and the hand back to the client, for both looks. */
export function useConsent(request: AuthorizationRequest) {
  const [pending, setPending] = useState<null | "approve" | "deny">(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Set once the decision is made and we are handing the browser back to the
  // client. See the handoff state below for why this is a screen and not just
  // a redirect.
  const [handoff, setHandoff] = useState<null | {
    decision: "approve" | "deny";
    url: string;
  }>(null);

  async function decide(decision: "approve" | "deny") {
    setPending(decision);
    setFailure(null);
    const result =
      decision === "approve"
        ? await approveAuthorization(request)
        : await denyAuthorization(request);

    if (!result.ok) {
      setPending(null);
      setFailure(result.description);
      return;
    }
    // Show the handoff first, then navigate after a beat. A full navigation,
    // not a router
    // push: the destination belongs to the OAuth client (usually a loopback
    // listener on the user's own machine) and is not a route in this app.
    setHandoff({ decision, url: result.redirectTo });
    window.setTimeout(() => {
      window.location.href = result.redirectTo;
    }, HANDOFF_PAUSE_MS[decision]);
  }

  return { pending, failure, handoff, decide };
}
