import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from "./firebase-client";

/** Why no email was asked for, in words for whoever asked. */
export class PasswordResetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PasswordResetError";
  }
}

/** Firebase refuses to put this site's address behind the "Continue" button of its page. */
const RETURN_ADDRESS_REFUSED = new Set([
  "auth/unauthorized-continue-uri",
  "auth/invalid-continue-uri",
  "auth/missing-continue-uri",
]);

/** What Firebase answers when it knows something about the account. Never passed on. */
const SAYS_WHO_HAS_AN_ACCOUNT = new Set(["auth/user-not-found", "auth/user-disabled"]);

/**
 * Asks Firebase to email a link for choosing a new password. Firebase sends the mail, hosts the
 * page behind the link, and refuses a link that is used or too old.
 *
 * Resolves the same way whether or not the address has an account, so this form cannot be used to
 * find out who is a member. The address is never logged.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  if (!auth) {
    throw new PasswordResetError(
      "Password resets are not available right now. Please try again later.",
    );
  }
  try {
    try {
      await sendPasswordResetEmail(auth, email, {
        url: `${window.location.origin}/signin`,
      });
    } catch (error) {
      if (!RETURN_ADDRESS_REFUSED.has(codeOf(error))) throw error;
      await sendPasswordResetEmail(auth, email);
    }
  } catch (error) {
    const code = codeOf(error);
    if (SAYS_WHO_HAS_AN_ACCOUNT.has(code)) return;
    throw new PasswordResetError(wordsFor(code));
  }
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

function wordsFor(code: string): string {
  switch (code) {
    case "auth/invalid-email":
    case "auth/missing-email":
      return "Enter a valid email address.";
    case "auth/too-many-requests":
    case "auth/quota-exceeded":
      return "Too many requests. Wait a few minutes, then try again.";
    case "auth/network-request-failed":
      return "We could not send the request. Check your connection, then try again.";
    default:
      return "We could not send the email. Please try again.";
  }
}
