"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, Mail } from "lucide-react";
import { cn } from "~/@/lib/utils";
import { trackDigestSubscribe } from "~/@/lib/funnel/funnel-analytics";

const STORAGE_KEY = "shorted_digest_subscribed";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Lightweight Connect Unary JSON call to RegisterService.RegisterEmail via the
 * same-origin Next.js rewrite (`/register.v1.RegisterService/:path*`). Avoids
 * pulling `@connectrpc/*` and `@bufbuild/protobuf` (~27 kB gzipped) into
 * lightweight public pages like `/pulse`.
 */
async function subscribeDigestEmail(email: string): Promise<void> {
  const res = await fetch("/register.v1.RegisterService/RegisterEmail", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Connect-Protocol-Version": "1",
    },
    body: JSON.stringify({ email }),
  });

  if (res.ok) return;

  let message = "";
  try {
    const errJson = (await res.json()) as { message?: string; code?: string };
    message = `${errJson.code ?? ""} ${errJson.message ?? ""}`.trim();
  } catch {
    // Non-JSON error body
  }
  throw new Error(message || `HTTP ${res.status}`);
}

export type DigestSource =
  | "pulse"
  | "digest"
  | "alerts"
  | "calculators"
  | "templates"
  | "stock"
  | "top"
  | "compare"
  | "blog"
  | "learn"
  | "market"
  | "divergence"
  | "backtest"
  | "screener"
  | "traders"
  | "features";

interface DigestOptInFormProps {
  /** Short contextual label for analytics/a11y clarity. */
  source?: DigestSource;
  compact?: boolean;
  className?: string;
}

export function DigestOptInForm({
  source = "pulse",
  compact = false,
  className,
}: DigestOptInFormProps) {
  const [email, setEmail] = useState("");
  const [subscribedEmail, setSubscribedEmail] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "submitting" | "subscribed" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (typeof window !== "undefined" && window.localStorage.getItem(STORAGE_KEY) === "1") {
        setStatus("subscribed");
      }
    } catch {
      // Ignore restricted storage contexts
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleaned)) {
      setStatus("error");
      setErrorMessage("Enter a valid email address (e.g. you@domain.com.au).");
      return;
    }

    setStatus("submitting");
    setErrorMessage(null);

    try {
      await subscribeDigestEmail(cleaned);
      setStatus("subscribed");
      setSubscribedEmail(cleaned);
      setEmail("");
      trackDigestSubscribe(source, "subscribed");
      try {
        window.localStorage.setItem(STORAGE_KEY, "1");
      } catch {
        // Ignore storage restrictions
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/already/i.test(msg)) {
        setStatus("subscribed");
        setSubscribedEmail(cleaned);
        trackDigestSubscribe(source, "already_subscribed");
        try {
          window.localStorage.setItem(STORAGE_KEY, "1");
        } catch {
          // Ignore
        }
        return;
      }
      setStatus("error");
      setErrorMessage(
        "Could not subscribe right now. Please try again in a moment.",
      );
    }
  };

  if (status === "subscribed") {
    const signupHref = subscribedEmail
      ? `/signup?email=${encodeURIComponent(subscribedEmail)}`
      : "/signup";
    return (
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain",
          className,
        )}
      >
        <span className="inline-flex items-center gap-2 font-medium">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          You&apos;re subscribed to the Weekly ASX Short-Squeeze Digest.
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={signupHref}
            prefetch={false}
            className="underline underline-offset-2 font-semibold hover:no-underline"
          >
            Create free account
          </Link>
          <span aria-hidden>·</span>
          <Link
            href="/pulse/digest"
            prefetch={false}
            className="underline underline-offset-2 font-medium hover:no-underline"
          >
            Read latest issue
          </Link>
          <span aria-hidden>·</span>
          <Link
            href="/alerts"
            prefetch={false}
            className="underline underline-offset-2 font-medium hover:no-underline"
          >
            Set stock alerts
          </Link>
        </div>
      </div>
    );
  }

  const inputId = `digest-optin-email-${source}`;

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      className={cn("space-y-1.5", className)}
    >
      {/* The uplift wraps the button under the field: in a narrow side card (the stock
          page's Track card) the row otherwise runs past the card's edge. Today's site
          keeps its one-row layout. */}
      <div className={cn("flex flex-col gap-2 sm:flex-row uplift:sm:flex-wrap", compact && "sm:items-center")}>
        <div className="relative flex-1 min-w-[210px]">
          <label htmlFor={inputId} className="sr-only">
            Email address for Weekly ASX Short-Squeeze Digest
          </label>
          <Mail
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground"
            aria-hidden
          />
          <input
            id={inputId}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            disabled={status === "submitting"}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (status === "error") {
                setStatus("idle");
                setErrorMessage(null);
              }
            }}
            placeholder="you@domain.com.au"
            aria-invalid={status === "error"}
            aria-describedby={errorMessage ? `${inputId}-error` : `${inputId}-hint`}
            className="h-9 w-full rounded-md border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>
        <button
          type="submit"
          disabled={status === "submitting"}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 transition-colors"
        >
          {status === "submitting" ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              Subscribing…
            </>
          ) : (
            "Get Weekly Digest"
          )}
        </button>
      </div>
      {errorMessage ? (
        <p
          id={`${inputId}-error`}
          role="alert"
          className="text-[11px] text-destructive"
        >
          {errorMessage}
        </p>
      ) : (
        <p id={`${inputId}-hint`} className="text-[11px] text-muted-foreground">
          Free every Sunday AEST · Official ASIC T+4 movers &amp; squeeze scores ·
          No spam, 1-click unsubscribe.
        </p>
      )}
    </form>
  );
}
