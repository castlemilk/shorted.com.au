"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { isOAuthCallback } from "~/app/signin/oauth-callback";
import { swapsForm } from "~/app/signin/use-password-reset";
import { useSignIn } from "~/app/signin/use-sign-in";
import { GoogleLogo } from "~/@/components/ui/google-logo";
import { useAuthCallback } from "~/@/hooks/use-auth-callback";
import { authPageHref, passwordResetHref } from "~/@/lib/auth-redirect";
import { Button, Icon, TextLink } from "../primitives";
import { AuthCaption, AuthHead } from "./auth-frame";
import { AuthError, AuthField, GoogleButton, Legal, Or, Spinner, Submit } from "./auth-parts";
import { PasswordResetForm } from "./password-reset-form";

/** The sign-in form. Everything it does is in app/signin/use-sign-in.ts. */
export function SignInForm() {
  const {
    callbackUrl,
    isOAuthFlow,
    isResetting,
    email,
    setEmail,
    password,
    setPassword,
    pending,
    remembered,
    showPassword,
    setShowPassword,
    error,
    passwordInput,
    isBusy,
    handleGoogleSignIn,
    handleContinue,
    handleForget,
    handleCredentialsSignIn,
  } = useSignIn();
  const name = remembered?.name?.trim();

  if (isResetting) {
    return (
      <PasswordResetForm
        email={email}
        setEmail={setEmail}
        backHref={authPageHref("/signin", callbackUrl)}
      />
    );
  }

  return (
    <>
      {isOAuthFlow ? (
        <AuthHead kicker="Authorise an application" title="Sign in to continue">
          An application is waiting to connect to your Shorted account. You&rsquo;ll see exactly who
          is asking, and what they can read, before anything is shared.
        </AuthHead>
      ) : remembered ? (
        <AuthHead title="Welcome back">Pick up where you left off.</AuthHead>
      ) : (
        <AuthHead title="Sign in">Your watchlists, portfolio and insights, in one place.</AuthHead>
      )}

      {remembered && (
        <section className="sh-auth-last" aria-label="Last used on this device">
          <div className="sh-auth-last-row">
            <span className="sh-auth-last-mark">
              {remembered.method === "google" ? (
                <GoogleLogo className="sh-auth-google" />
              ) : (
                <Icon name="user" size={20} />
              )}
            </span>
            <span className="sh-auth-last-who">
              <span>Last used on this device</span>
              <b>{name ? remembered.name : remembered.email}</b>
              {remembered.name && <span>{remembered.email}</span>}
            </span>
            <Button
              variant="ghost"
              size="sm"
              icon="close"
              aria-label="Forget this account"
              onClick={handleForget}
              disabled={isBusy}
            />
          </div>
          <Button
            variant="primary"
            size="lg"
            className="sh-btn--full sh-btn--mark"
            onClick={handleContinue}
            disabled={isBusy}
          >
            {(pending === "resume" || (pending === "google" && remembered.method === "google")) && (
              <Spinner />
            )}
            <span className="sh-auth-clip">
              Continue as {name ? name.split(" ")[0] : remembered.email}
            </span>
          </Button>
        </section>
      )}

      {error && <AuthError>{error}</AuthError>}

      <GoogleButton
        busy={pending === "google"}
        onClick={() => handleGoogleSignIn(undefined, Boolean(remembered))}
        disabled={isBusy}
      />
      <Or>or</Or>

      <form className="sh-auth-fields" onSubmit={handleCredentialsSignIn} autoComplete="on">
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
          disabled={isBusy}
          required
        />
        <AuthField
          ref={passwordInput}
          id="password"
          name="password"
          label="Password"
          aside={
            <TextLink className="sh-auth-forgot" {...swapsForm(passwordResetHref(callbackUrl))}>
              Forgot password?
            </TextLink>
          }
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          placeholder="Enter your password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={isBusy}
          required
          className="sh-auth-password"
        >
          <button
            type="button"
            className="sh-auth-show"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
            disabled={isBusy}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </AuthField>
        {/* The remembered account's own button is the page's one coral button when it is there. */}
        <Submit busy={pending === "password"} disabled={isBusy} wait="Signing in..." quiet={Boolean(remembered)}>
          Sign in
        </Submit>
      </form>

      <p className="sh-auth-other">
        Don&apos;t have an account?{" "}
        <TextLink href={authPageHref("/signup", callbackUrl)}>Sign up</TextLink>
      </p>
      <Legal doing="signing in" />
    </>
  );
}

/** The picture's words: what is about to happen to someone connecting an app, or `children`. */
export function SignInCaption({ children }: { children: ReactNode }) {
  const { callbackUrl } = useAuthCallback(useSearchParams().get("callbackUrl"));
  if (!isOAuthCallback(callbackUrl)) return children;
  return (
    <AuthCaption
      kicker="Connecting an application"
      title="Nothing is granted until you approve it on the next screen."
    />
  );
}
