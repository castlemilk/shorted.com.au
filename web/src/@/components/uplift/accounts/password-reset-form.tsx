"use client";

import { RESET_WORDS, swapsForm, usePasswordReset } from "~/app/signin/use-password-reset";
import { Button, TextLink } from "../primitives";
import { AuthHead } from "./auth-frame";
import { AuthError, AuthField, Submit } from "./auth-parts";

/** Asks for the address to send a new-password link to. It does what app/signin/use-password-reset.ts does. */
export function PasswordResetForm({
  email,
  setEmail,
  backHref,
}: {
  email: string;
  setEmail: (email: string) => void;
  backHref: string;
}) {
  const { sending, sentTo, error, answer, field, handleReset, askAgain } = usePasswordReset(setEmail);
  const back = (
    <p className="sh-auth-other">
      <TextLink {...swapsForm(backHref)}>Back to sign in</TextLink>
    </p>
  );

  if (sentTo) {
    return (
      <div ref={answer} role="status" tabIndex={-1} className="sh-auth-sent">
        <AuthHead title={RESET_WORDS.sentTitle}>{RESET_WORDS.sentTo(sentTo)}</AuthHead>
        <ul>
          {RESET_WORDS.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
        <Button size="lg" className="sh-btn--full" onClick={askAgain}>
          Send another email
        </Button>
        {back}
      </div>
    );
  }

  return (
    <>
      <AuthHead title={RESET_WORDS.title}>{RESET_WORDS.intro}</AuthHead>
      {error && <AuthError>{error}</AuthError>}
      <form className="sh-auth-fields" onSubmit={handleReset}>
        <AuthField
          ref={field}
          id="reset-email"
          name="email"
          label="Email"
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="name@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={sending}
          required
        />
        <Submit busy={sending} disabled={sending} wait="Sending...">
          Send reset link
        </Submit>
      </form>
      <p className="sh-auth-other">{RESET_WORDS.google}</p>
      {back}
    </>
  );
}
