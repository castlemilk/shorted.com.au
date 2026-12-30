"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import type Link from "next/link";
import { PasswordResetError, requestPasswordReset } from "@/lib/password-reset";

/** What both looks say, so that they never differ on what a reset does. */
export const RESET_WORDS = {
  title: "Reset your password",
  intro: "Enter your email and we'll send you a link to choose a new one.",
  google: "Signed up with Google? You have no password to reset: go back and continue with Google.",
  sentTitle: "Check your email",
  /** The same for every address, so it tells nobody who is a member. */
  sentTo: (email: string) =>
    `If ${email} has a Shorted account, a link to choose a new password is on its way.`,
  notes: [
    "It can take a few minutes. Look in your spam folder too.",
    "The link works once, and only for a while. If you ask again, use the newest email.",
    "A new password signs you out of this website on your other devices within a few minutes. Apps you connected and API tokens keep working.",
  ],
} as const;

/**
 * For a link between the sign-in form and this one. Only the address changes, without asking the
 * server for the page again, so the form keeps what was typed and Back works.
 */
export function swapsForm(
  href: string,
): Pick<ComponentProps<typeof Link>, "href" | "onNavigate"> {
  return {
    href,
    onNavigate: (event) => {
      event.preventDefault();
      window.history.pushState(null, "", href);
    },
  };
}

/** Everything the "Reset your password" form does, for both looks. */
export function usePasswordReset(setEmail: (email: string) => void) {
  const [sending, setSending] = useState(false);
  /** The address the last email was asked for. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const answer = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  // The form and the answer give way to each other, and to the sign-in form: move focus along, or
  // a keyboard is left nowhere.
  useEffect(() => {
    if (sentTo) answer.current?.focus();
    else field.current?.focus();
  }, [sentTo]);

  const handleReset = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current) return;
    // From the DOM, for a password manager that fills without telling React.
    const entered = new FormData(event.currentTarget).get("email");
    const email = typeof entered === "string" ? entered.trim() : "";
    if (!email) {
      setError("Enter your email address.");
      return;
    }
    setEmail(email);
    busy.current = true;
    setSending(true);
    setError(null);
    try {
      await requestPasswordReset(email);
      setSentTo(email);
    } catch (err: unknown) {
      setError(
        err instanceof PasswordResetError
          ? err.message
          : "We could not send the email. Please try again.",
      );
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  return { sending, sentTo, error, answer, field, handleReset, askAgain: () => setSentTo(null) };
}
