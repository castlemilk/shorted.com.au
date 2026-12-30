"use client";

import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { authPageHref, passwordResetHref } from "@/lib/auth-redirect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  LoaderCircle,
  CircleAlert,
  Lock,
  ArrowRight,
  Eye,
  EyeOff,
  UserRound,
  X,
} from "lucide-react";
import { GoogleLogo } from "@/components/ui/google-logo";
import { PasswordResetPanel } from "./password-reset-panel";
import { swapsForm } from "./use-password-reset";
import { useSignIn } from "./use-sign-in";

function SignInForm() {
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-muted/20">
      {/*
        Split on large screens: the brand holds the left, the form holds the
        right. Below lg it collapses to the single centred card it has always
        been — a two-column sign-in on a phone is just a logo pushing the form
        below the fold.
      */}
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-6 sm:py-10 lg:min-h-[calc(100vh-8rem)] lg:grid-cols-2 lg:gap-16">
        <aside className="hidden lg:flex lg:flex-col lg:justify-center lg:gap-8">
          <div className="h-40 w-40">
            {/* Fixed width/height, not fill + sizes: a 1x/2x srcset (256w,
                384w) instead of all 16 configured widths. h-full w-full keeps
                the box over preflight's height:auto. */}
            <Image
              src="/logo.png"
              alt="Shorted"
              width={160}
              height={160}
              className="h-full w-full object-contain"
              priority
            />
          </div>
          <div className="space-y-4">
            <h1 className="text-4xl font-bold leading-tight tracking-tight">
              Track what the
              <br />
              market is <span className="text-primary">betting against</span>.
            </h1>
            <p className="max-w-md text-base leading-relaxed text-muted-foreground">
              Official ASIC short positions for every ASX-listed stock, updated
              daily. Plus house prices, economic series, and what your
              representatives declare.
            </p>
          </div>
          {isOAuthFlow ? (
            <div className="max-w-md rounded-lg border border-primary/25 bg-primary/5 p-4">
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <Lock className="h-3.5 w-3.5" />
                <span>Connecting an application</span>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                Read-only access, to data you can already see. Nothing is
                granted until you approve it on the next screen, and you can
                revoke it at any time.
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Data sourced from ASIC with a T+4 trading day delay. Not financial
              advice.
            </p>
          )}
        </aside>

        <div className="flex min-w-0 w-full justify-center lg:justify-start">
          <Card className="min-w-0 w-full max-w-md shadow-lg">
            {isResetting ? (
              <PasswordResetPanel
                email={email}
                setEmail={setEmail}
                backHref={authPageHref("/signin", callbackUrl)}
              />
            ) : (
              <>
                <CardHeader className="space-y-4 pb-6">
                  <div className="flex justify-center lg:hidden">
                    <div className="h-16 w-16">
                      <Image
                        src="/logo.png"
                        alt="Shorted Logo"
                        width={64}
                        height={64}
                        className="h-full w-full object-contain"
                        priority
                      />
                    </div>
                  </div>
                  <div className="text-center space-y-2 lg:text-left">
                    {isOAuthFlow ? (
                      <>
                        <div className="flex items-center justify-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground lg:justify-start">
                          <Lock className="h-3.5 w-3.5" />
                          <span>Authorise an application</span>
                        </div>
                        <CardTitle className="text-3xl font-bold tracking-tight">
                          Sign in to continue
                        </CardTitle>
                        <CardDescription className="text-base">
                          An application is waiting to connect to your Shorted
                          account. You&rsquo;ll see exactly who is asking, and what
                          they can read, before anything is shared.
                        </CardDescription>
                      </>
                    ) : (
                      <>
                        <CardTitle className="text-3xl font-bold tracking-tight">
                          {remembered ? "Welcome back" : "Welcome to Shorted"}
                        </CardTitle>
                        <CardDescription className="text-base">
                          {remembered
                            ? "Pick up where you left off."
                            : "Your watchlists, portfolio and insights, in one place."}
                        </CardDescription>
                      </>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-6">
                  {remembered && (
                    <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Last used on this device
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground"
                          aria-label="Forget this account"
                          onClick={handleForget}
                          disabled={isBusy}
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                      <div className="mb-4 flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-background text-primary">
                          {remembered.method === "google" ? (
                            <GoogleLogo className="h-5 w-5" />
                          ) : (
                            <UserRound className="h-5 w-5" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {remembered.name?.trim()
                              ? remembered.name
                              : remembered.email}
                          </p>
                          {remembered.name && (
                            <p className="truncate text-xs text-muted-foreground">
                              {remembered.email}
                            </p>
                          )}
                        </div>
                      </div>
                      <Button
                        className="h-11 min-w-0 w-full gap-2 overflow-hidden"
                        onClick={handleContinue}
                        disabled={isBusy}
                      >
                        {pending === "resume" ||
                        (pending === "google" && remembered.method === "google") ? (
                          <LoaderCircle
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span className="truncate">
                          Continue as{" "}
                          {remembered.name?.trim()
                            ? remembered.name.trim().split(" ")[0]
                            : remembered.email}
                        </span>
                      </Button>
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                      <CircleAlert
                        className="mt-0.5 h-4 w-4 flex-shrink-0"
                        aria-hidden="true"
                      />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* Google Sign In */}
                  <Button
                    variant="outline"
                    className="w-full h-12 text-base font-medium"
                    onClick={() =>
                      handleGoogleSignIn(undefined, Boolean(remembered))
                    }
                    disabled={isBusy}
                  >
                    {pending === "google" ? (
                      <LoaderCircle className="mr-2 h-5 w-5 animate-spin" />
                    ) : (
                      <GoogleLogo className="mr-2 h-5 w-5" />
                    )}
                    <span>Continue with Google</span>
                  </Button>

                  {/* Divider */}
                  <div className="relative">
                    <div className="absolute inset-0 flex items-center">
                      <span className="w-full border-t" />
                    </div>
                    <div className="relative flex justify-center text-xs uppercase">
                      <span className="bg-card px-2 text-muted-foreground">
                        Or continue with
                      </span>
                    </div>
                  </div>

                  {/* Email/Password Form */}
                  <form
                    onSubmit={handleCredentialsSignIn}
                    autoComplete="on"
                    className="space-y-4"
                  >
                    <div className="space-y-2">
                      <label
                        htmlFor="email"
                        className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                      >
                        Email
                      </label>
                      <Input
                        id="email"
                        name="email"
                        type="email"
                        autoComplete="username"
                        inputMode="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="name@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        disabled={isBusy}
                        required
                        className="h-11"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-baseline justify-between gap-3">
                        <label
                          htmlFor="password"
                          className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                        >
                          Password
                        </label>
                        <Link
                          {...swapsForm(passwordResetHref(callbackUrl))}
                          className="text-sm text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
                        >
                          Forgot password?
                        </Link>
                      </div>
                      <div className="relative">
                        <Input
                          ref={passwordInput}
                          id="password"
                          name="password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="current-password"
                          placeholder="Enter your password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          disabled={isBusy}
                          required
                          className="h-11 pr-12"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="absolute right-1 top-1 h-9 w-9 text-muted-foreground"
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                          aria-pressed={showPassword}
                          onClick={() => setShowPassword((visible) => !visible)}
                          disabled={isBusy}
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </Button>
                      </div>
                    </div>

                    <Button
                      type="submit"
                      className="w-full h-11 text-base font-medium"
                      disabled={isBusy}
                    >
                      {pending === "password" ? (
                        <>
                          <LoaderCircle className="mr-2 h-5 w-5 animate-spin" />
                          Signing in...
                        </>
                      ) : (
                        "Sign in"
                      )}
                    </Button>
                  </form>

                  {/* Sign Up Link */}
                  <div className="text-center text-sm text-muted-foreground">
                    Don&apos;t have an account?{" "}
                    <Link
                      href={authPageHref("/signup", callbackUrl)}
                      className="font-medium text-primary underline underline-offset-4 hover:text-primary/80 transition-colors"
                    >
                      Sign up
                    </Link>
                  </div>

                  {/* Footer Text */}
                  <div className="text-center text-sm text-muted-foreground pt-2">
                    By signing in, you agree to our{" "}
                    <a
                      href="/terms"
                      className="underline underline-offset-4 hover:text-foreground transition-colors"
                    >
                      Terms of Service
                    </a>{" "}
                    and{" "}
                    <a
                      href="/privacy"
                      className="underline underline-offset-4 hover:text-foreground transition-colors"
                    >
                      Privacy Policy
                    </a>
                  </div>
                </CardContent>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          Loading...
        </div>
      }
    >
      <SignInForm />
    </Suspense>
  );
}
