"use client";

import Link from "next/link";
import { ArrowLeft, CircleAlert, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RESET_WORDS, swapsForm, usePasswordReset } from "./use-password-reset";

/** The sign-in card's other side: asks for the address to send a new-password link to. */
export function PasswordResetPanel({
  email,
  setEmail,
  backHref,
}: {
  email: string;
  setEmail: (email: string) => void;
  backHref: string;
}) {
  const { sending, sentTo, error, answer, field, handleReset, askAgain } =
    usePasswordReset(setEmail);

  const back = (
    <Link
      {...swapsForm(backHref)}
      className="inline-flex items-center gap-2 text-sm font-medium text-primary underline underline-offset-4 transition-colors hover:text-primary/80"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to sign in
    </Link>
  );

  if (sentTo) {
    return (
      <div
        ref={answer}
        role="status"
        tabIndex={-1}
        className="focus:outline-none"
      >
        <CardHeader className="space-y-2 pb-6 text-center lg:text-left">
          <CardTitle className="text-3xl font-bold tracking-tight">
            {RESET_WORDS.sentTitle}
          </CardTitle>
          <CardDescription className="break-words text-base">
            {RESET_WORDS.sentTo(sentTo)}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            {RESET_WORDS.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full text-base font-medium"
            onClick={askAgain}
          >
            Send another email
          </Button>
          {back}
        </CardContent>
      </div>
    );
  }

  return (
    <>
      <CardHeader className="space-y-2 pb-6 text-center lg:text-left">
        <CardTitle className="text-3xl font-bold tracking-tight">
          {RESET_WORDS.title}
        </CardTitle>
        <CardDescription className="text-base">
          {RESET_WORDS.intro}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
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
        <form onSubmit={handleReset} className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="reset-email"
              className="text-sm font-medium leading-none"
            >
              Email
            </label>
            <Input
              ref={field}
              id="reset-email"
              name="email"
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
              className="h-11"
            />
          </div>
          <Button
            type="submit"
            className="h-11 w-full text-base font-medium"
            disabled={sending}
          >
            {sending ? (
              <>
                <LoaderCircle
                  className="mr-2 h-5 w-5 animate-spin"
                  aria-hidden="true"
                />
                Sending...
              </>
            ) : (
              "Send reset link"
            )}
          </Button>
        </form>
        <p className="text-sm text-muted-foreground">{RESET_WORDS.google}</p>
        {back}
      </CardContent>
    </>
  );
}
