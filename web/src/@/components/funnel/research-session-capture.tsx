"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowRight, X } from "lucide-react";
import { DigestOptInForm } from "~/@/components/pulse/digest-opt-in-form";
import {
  trackResearchCaptureCta,
  trackResearchCaptureShown,
} from "~/@/lib/funnel/funnel-analytics";

const SESSION_TICKERS_KEY = "shorted_session_tickers_v1";
const DISMISSED_KEY = "shorted_session_capture_dismissed_v1";
const DIGEST_SUBSCRIBED_KEY = "shorted_digest_subscribed";
const TRIGGER_THRESHOLD = 3;

interface ResearchSessionCaptureProps {
  stockCode: string;
}

/**
 * Quiet behavioral capture card shown to anonymous visitors after they inspect
 * 3+ distinct ASX stock pages in a session. Never renders for signed-in users,
 * existing digest subscribers, or anyone who dismissed it.
 */
export function ResearchSessionCapture({
  stockCode,
}: ResearchSessionCaptureProps) {
  const { status } = useSession();
  const [recentTickers, setRecentTickers] = useState<string[]>([]);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (status !== "unauthenticated") {
      setVisible(false);
      return;
    }

    const code = stockCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,5}$/.test(code)) return;

    try {
      if (
        window.localStorage.getItem(DISMISSED_KEY) === "1" ||
        window.localStorage.getItem(DIGEST_SUBSCRIBED_KEY) === "1"
      ) {
        return;
      }

      const raw = window.sessionStorage.getItem(SESSION_TICKERS_KEY);
      const prev: string[] = raw ? (JSON.parse(raw) as string[]) : [];
      const unique = Array.from(
        new Set([...prev.filter((c) => typeof c === "string" && c !== code), code]),
      ).slice(-6);
      window.sessionStorage.setItem(SESSION_TICKERS_KEY, JSON.stringify(unique));

      if (unique.length >= TRIGGER_THRESHOLD) {
        setRecentTickers(unique.slice(-3));
        const timer = window.setTimeout(() => {
          setVisible(true);
          trackResearchCaptureShown(unique.length);
        }, 2500);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // Ignore restricted storage contexts
    }
  }, [status, stockCode]);

  const handleDismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Ignore
    }
  };

  if (!visible || recentTickers.length < TRIGGER_THRESHOLD) return null;

  const tickerHeadline = `${recentTickers[0]}, ${recentTickers[1]} & ${recentTickers[2]}`;

  return (
    <aside
      aria-label="Track your researched ASX stocks"
      className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-sm rounded-lg border border-primary/35 bg-card/95 backdrop-blur-md p-4 shadow-xl space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
            Researching {tickerHeadline}
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Get the free Sunday ASX Short-Squeeze Digest or create a free
            account to save a watchlist and raise export limits.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss research prompt"
          className="rounded border border-border p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors shrink-0"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>

      <DigestOptInForm source="stock" compact />

      <div className="flex items-center justify-between pt-1 border-t border-border/60 text-[11px]">
        <Link
          href={`/signup?callbackUrl=${encodeURIComponent(`/shorts/${stockCode}`)}`}
          prefetch={false}
          onClick={() => trackResearchCaptureCta("signup")}
          className="inline-flex items-center gap-1 font-mono font-semibold text-primary hover:underline"
        >
          Create free account
          <ArrowRight className="h-3 w-3" aria-hidden />
        </Link>
        <Link
          href="/pricing"
          prefetch={false}
          onClick={() => trackResearchCaptureCta("pricing")}
          className="font-mono text-muted-foreground hover:text-foreground hover:underline"
        >
          View Premium
        </Link>
      </div>
    </aside>
  );
}
