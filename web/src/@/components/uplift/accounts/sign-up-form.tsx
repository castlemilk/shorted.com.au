"use client";

import { useSignUp } from "~/app/signup/use-sign-up";
import { authPageHref } from "~/@/lib/auth-redirect";
import { TextLink } from "../primitives";
import { AuthHead } from "./auth-frame";
import { AuthError, AuthField, GoogleButton, Legal, Or, Submit } from "./auth-parts";

/** The sign-up form. Everything it does is in app/signup/use-sign-up.ts. */
export function SignUpForm() {
  const {
    callbackUrl,
    name,
    setName,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    subscribeDigest,
    setSubscribeDigest,
    isLoading,
    isGoogleLoading,
    error,
    handleGoogleSignUp,
    handleSignUp,
  } = useSignUp();
  const busy = isLoading || isGoogleLoading;

  return (
    <>
      <AuthHead title="Create an account">
        Sign up to track short positions and build your portfolio.
      </AuthHead>
      <GoogleButton busy={isGoogleLoading} onClick={handleGoogleSignUp} disabled={busy} />
      <Or>or with email</Or>

      <form className="sh-auth-fields" onSubmit={handleSignUp}>
        <AuthField
          id="name"
          name="name"
          label="Name"
          aside={<span className="sh-auth-optional">Optional</span>}
          type="text"
          autoComplete="name"
          placeholder="Your name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={busy}
        />
        <AuthField
          id="email"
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
          disabled={busy}
          required
        />
        <AuthField
          id="password"
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          minLength={6}
          placeholder="At least 6 characters"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={busy}
          required
        />
        <AuthField
          id="confirmPassword"
          name="confirmPassword"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          minLength={6}
          placeholder="Repeat your password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          disabled={busy}
          required
        />
        <label className="sh-auth-check">
          <input
            type="checkbox"
            name="subscribeDigest"
            checked={subscribeDigest}
            onChange={(event) => setSubscribeDigest(event.target.checked)}
          />
          <span>
            Send me the free Weekly ASX Short-Squeeze Digest every Sunday (unsubscribe anytime).
          </span>
        </label>
        {error && <AuthError>{error}</AuthError>}
        <Submit busy={isLoading} disabled={busy} wait="Creating account...">
          Sign up
        </Submit>
      </form>

      <p className="sh-auth-other">
        Already have an account?{" "}
        <TextLink href={authPageHref("/signin", callbackUrl)}>Sign in</TextLink>
      </p>
      <Legal doing="signing up" />
    </>
  );
}
