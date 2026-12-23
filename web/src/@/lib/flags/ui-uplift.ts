// Which look a visitor gets: today's site (classic) or the uplift.
//
// Pure: the middleware gathers the inputs (the snapshot, the preview cookie,
// the signed-in identity) and applies the answer (cookies, twin rewrites).
// Operator notes: docs/feature/ui-uplift/README.md.

import { UI_FLAG_KEY, type UiVariant } from "@/lib/ui-variant";

import { evaluateFlaggrBooleanLocally, type FlaggrFlag, type FlaggrSnapshot } from "./flaggr";

export type UiDecisionReason =
  /** The flag exists and is switched off in Flaggr: classic for everyone, previews included. */
  | "kill-switch"
  /** The visitor chose a look with ?ui= (the preview cookie). */
  | "preview"
  /** The flag was evaluated for this visitor. */
  | "flag"
  /** Flaggr answered, but the service has no such flag. */
  | "flag-missing"
  /** FLAGGR_API_KEY or FLAGGR_SERVICE_ID is not set. */
  | "unconfigured"
  /** Flaggr is configured but no snapshot was available in time. */
  | "unavailable";

export interface UiDecision {
  variant: UiVariant;
  reason: UiDecisionReason;
}

export interface UiIdentity {
  /** The session's user id. */
  userId?: string;
  email?: string;
}

export interface UiDecisionInput {
  /** Whether FLAGGR_API_KEY and FLAGGR_SERVICE_ID are set. */
  configured: boolean;
  snapshot: FlaggrSnapshot | null;
  /** The preview cookie's value, already parsed. */
  preview: UiVariant | null;
  /** The signed-in visitor, when there is one. */
  identity?: UiIdentity | null;
}

/** The uplift flag in a snapshot, or null. */
export function upliftFlagIn(snapshot: FlaggrSnapshot | null): FlaggrFlag | null {
  if (!snapshot || !Object.prototype.hasOwnProperty.call(snapshot.flags, UI_FLAG_KEY)) return null;
  return snapshot.flags[UI_FLAG_KEY] ?? null;
}

/** "uplift" or "classic" from a cookie value; anything else is no choice. */
export function parseUiPreview(value: string | null | undefined): UiVariant | null {
  return value === "uplift" || value === "classic" ? value : null;
}

/**
 * Whether the decision would read the visitor's identity: only when no preview
 * decides it and the flag is there and switched on. The middleware uses this
 * to skip decoding the session for everyone else.
 */
export function decisionNeedsIdentity(input: Omit<UiDecisionInput, "identity">): boolean {
  if (!input.configured || input.preview) return false;
  const flag = upliftFlagIn(input.snapshot);
  return flag !== null && flag.enabled !== false;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value ? value : undefined;
}

/**
 * Decide the look, in this order:
 * 1. the flag exists and is disabled (the kill switch): classic for everyone;
 * 2. a preview cookie: that look;
 * 3. Flaggr unconfigured, unavailable, or without the flag: classic;
 * 4. the flag, evaluated with { targetingKey: user id or email, userId, email }.
 *
 * The kill switch ignores the flag's default value on purpose: in Flaggr a
 * disabled flag serves its default, and a default of true must not keep the
 * uplift on after someone switches the flag off.
 */
export function decideUiVariant(input: UiDecisionInput): UiDecision {
  const flag = upliftFlagIn(input.snapshot);
  if (flag && flag.enabled === false) return { variant: "classic", reason: "kill-switch" };
  if (input.preview) return { variant: input.preview, reason: "preview" };
  if (!input.configured) return { variant: "classic", reason: "unconfigured" };
  if (!input.snapshot) return { variant: "classic", reason: "unavailable" };
  if (!flag) return { variant: "classic", reason: "flag-missing" };

  const userId = nonEmpty(input.identity?.userId?.trim().slice(0, 128));
  const email = nonEmpty(input.identity?.email?.trim().toLowerCase().slice(0, 160));
  const on = evaluateFlaggrBooleanLocally(flag, {
    targetingKey: userId ?? email,
    userId,
    email,
  });
  return { variant: on ? "uplift" : "classic", reason: "flag" };
}
