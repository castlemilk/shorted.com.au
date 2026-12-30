"use client";

import { useState } from "react";
import Link from "next/link";
import { usePublicPathname } from "~/@/lib/uplift/use-public-pathname";
import { ArrowRight, X } from "lucide-react";
import { useSession } from "next-auth/react";
import { useSubscription } from "~/@/hooks/use-subscription";
import { planPricePerMonth } from "~/@/config/pricing";

const DISMISS_KEY = "shorted_funnel_banner_dismissed";

export function PremiumUpsellBanner() {
  const { data: session, status } = useSession();
  const { isPremium, isLoading, failed } = useSubscription();
  const pathname = usePublicPathname();
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.sessionStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });

  // Never show while loading, for Premium subscribers, when the plan could not be read, or when
  // dismissed this session
  if (status === "loading" || isLoading || isPremium || failed || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  };

  // Stage 1: Signed-out visitor -> invite to free account (save desks, higher quotas)
  if (!session) {
    return (
      <div className="container mx-auto px-4 pb-4">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
              Free Account
            </span>
            <p className="text-xs text-muted-foreground">
              Save custom dashboards, track watchlists and raise your 30-day
              export allowance — free forever.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href={`/signin?callbackUrl=${encodeURIComponent(pathname || "/")}`}
              prefetch={false}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Sign in free
              <ArrowRight className="h-3 w-3" aria-hidden />
            </Link>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss account notice"
              className="rounded border border-border p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Stage 2: Signed-in Free account -> invite to Premium ($4/mo)
  return (
    <div className="container mx-auto px-4 pb-4">
      <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/35 bg-card px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
            Premium · {planPricePerMonth("premium")}
          </span>
          <p className="text-xs text-muted-foreground">
            Add AI chat, email short-interest alerts and unlimited CSV/Markdown
            exports across Screener and Tear Sheets.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/pricing"
            prefetch={false}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Upgrade
            <ArrowRight className="h-3 w-3" aria-hidden />
          </Link>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss upgrade notice"
            className="rounded border border-border p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
