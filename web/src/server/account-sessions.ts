import { adminAuth } from "~/@/lib/firebase-admin";

/**
 * Which sign-ins an account still accepts.
 *
 * A Shorted session lives for 30 days on its own cookie, so resetting a password would leave
 * whoever is already signed in where they are. Firebase notes the moment an account's password
 * last changed (`tokensValidAfterTime`); a sign-in from before it is over.
 *
 * Only firebase-admin is imported here: auth.ts depends on this module.
 */

/** How long an answer is used again, and so how long an old session can outlive a reset. */
export const ACCOUNT_CHECK_MS = 5 * 60_000;
/** After a failed look-up, how long until the next. */
const RETRY_MS = 60_000;
/** A session must not wait on a slow Firebase. */
const PATIENCE_MS = 2_000;
const MOST_KEPT = 2_000;

interface Kept {
  /** Sign-ins before this moment are over. Null until Firebase has said. */
  validAfter: number | null;
  /** When Firebase was asked for it. */
  askedAt: number;
  askAgainAt: number;
}

const kept = new Map<string, Kept>();
const asking = new Map<string, Promise<void>>();

function keep(uid: string, answer: Kept) {
  kept.delete(uid);
  if (kept.size >= MOST_KEPT) {
    const [oldest] = kept.keys();
    if (oldest !== undefined) kept.delete(oldest);
  }
  kept.set(uid, answer);
}

/** Asks Firebase and keeps what it says, however late. Never throws. */
async function lookUp(uid: string): Promise<void> {
  const askedAt = Date.now();
  try {
    const { tokensValidAfterTime } = (await adminAuth.getUser(uid)) as {
      tokensValidAfterTime?: string;
    };
    const at = tokensValidAfterTime ? Date.parse(tokensValidAfterTime) : 0;
    const before = kept.get(uid);
    keep(uid, {
      // The moment only ever moves forward, so an older answer never replaces a newer one.
      validAfter: Math.max(Number.isFinite(at) ? at : 0, before?.validAfter ?? 0),
      askedAt: Math.max(askedAt, before?.askedAt ?? 0),
      askAgainAt: askedAt + ACCOUNT_CHECK_MS,
    });
  } catch (error) {
    // Expected for ids that are not Firebase accounts. Never logs the address.
    const code = (error as { code?: unknown } | null)?.code;
    console.warn(
      `[account-sessions] look-up unavailable (${typeof code === "string" ? code : "unknown"})`,
    );
    waitToRetry(uid);
  }
}

/** Keeps what is known of an account: a reset seen once is not forgotten when Firebase fails. */
function waitToRetry(uid: string) {
  const before = kept.get(uid);
  keep(uid, {
    validAfter: before?.validAfter ?? null,
    askedAt: before?.askedAt ?? 0,
    askAgainAt: Date.now() + RETRY_MS,
  });
}

async function lookUpWithPatience(uid: string, fresh: boolean): Promise<void> {
  let lookup = fresh ? undefined : asking.get(uid);
  if (!lookup) {
    const mine = lookUp(uid).finally(() => {
      if (asking.get(uid) === mine) asking.delete(uid);
    });
    asking.set(uid, mine);
    lookup = mine;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<"slow">((resolve) => {
    timer = setTimeout(() => resolve("slow"), PATIENCE_MS);
  });
  try {
    if ((await Promise.race([lookup, tooSlow])) === "slow") waitToRetry(uid);
  } finally {
    clearTimeout(timer);
  }
}

export interface SignInCheck {
  /**
   * - "ended": the password changed after the sign-in.
   * - "current": it did not.
   * - "unknown": Firebase could not say. Callers keep the session, so a fault at Firebase signs
   *   nobody out.
   */
  verdict: "current" | "ended" | "unknown";
  /** When Firebase was last asked (ms). The next check is due ACCOUNT_CHECK_MS after it. */
  askedAt: number;
}

/**
 * Whether a sign-in made at `signedInAt` (ms) still counts. `fresh` asks Firebase again even when
 * a recent answer is kept.
 */
export async function checkSignIn(
  uid: string,
  signedInAt: number,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<SignInCheck> {
  const known = kept.get(uid);
  if (fresh || !known || known.askAgainAt <= Date.now()) {
    await lookUpWithPatience(uid, fresh);
  }
  const { validAfter, askedAt } = kept.get(uid) ?? { validAfter: null, askedAt: 0 };
  if (validAfter !== null && signedInAt < validAfter) return { verdict: "ended", askedAt };
  const recent = validAfter !== null && Date.now() - askedAt < ACCOUNT_CHECK_MS;
  return { verdict: recent ? "current" : "unknown", askedAt };
}

/** For tests. */
export function forgetAccountChecks() {
  kept.clear();
  asking.clear();
}
