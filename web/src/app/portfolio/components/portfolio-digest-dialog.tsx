"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import {
  CheckCircle2,
  FileText,
  LoaderCircle,
  Mail,
  Monitor,
  Send,
  Smartphone,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/@/components/ui/dialog";
import { Button } from "~/@/components/ui/button";
import { renderPortfolioDigestEmail } from "~/@/lib/portfolio/portfolio-digest-email";
import { type HoldingShortExposure } from "./portfolio-short-brief";
import { cn } from "~/@/lib/utils";

interface PortfolioDigestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exposures: readonly HoldingShortExposure[];
}

type PreviewTab = "desktop" | "mobile" | "text";

export function PortfolioDigestDialog({
  open,
  onOpenChange,
  exposures,
}: PortfolioDigestDialogProps) {
  const { data: session } = useSession();
  const [tab, setTab] = useState<PreviewTab>("desktop");
  const [sending, setSending] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const rendered = useMemo(
    () =>
      renderPortfolioDigestEmail(exposures, {
        recipientName: session?.user?.name ?? null,
        siteUrl:
          typeof window !== "undefined"
            ? window.location.origin
            : "https://shorted.com.au",
      }),
    [exposures, session?.user?.name],
  );

  const handleSendNow = async () => {
    setSending(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/portfolio/digest/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exposures: exposures.slice(0, 50) }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        sentTo?: string;
        error?: string;
      };
      if (res.ok && data.ok) {
        setFeedback({
          ok: true,
          text: `Sent your portfolio short-exposure digest to ${data.sentTo ?? "your inbox"}.`,
        });
      } else {
        setFeedback({
          ok: false,
          text: data.error ?? `Could not send email (HTTP ${res.status}).`,
        });
      }
    } catch {
      setFeedback({
        ok: false,
        text: "Network error while sending digest email. Please retry.",
      });
    } finally {
      setSending(false);
    }
  };

  const handleSubscribeWeekly = async () => {
    const email = session?.user?.email?.trim();
    if (!email) return;
    setSubscribing(true);
    setFeedback(null);
    try {
      const res = await fetch("/register.v1.RegisterService/RegisterEmail", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Connect-Protocol-Version": "1",
        },
        body: JSON.stringify({ email }),
      });
      if (res.ok) {
        setSubscribed(true);
        setFeedback({
          ok: true,
          text: `Subscribed ${email} to the Sunday ASX Short-Squeeze Digest.`,
        });
      } else {
        setFeedback({
          ok: false,
          text: `Subscription failed (HTTP ${res.status}).`,
        });
      }
    } catch {
      setFeedback({
        ok: false,
        text: "Network error while subscribing. Please retry.",
      });
    } finally {
      setSubscribing(false);
    }
  };

  const passedChecks = rendered.checks.filter((c) => c.ok).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col gap-3 overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Mail className="h-4 w-4 text-primary" aria-hidden />
            Personalised Portfolio Short-Exposure Digest
          </DialogTitle>
          <DialogDescription className="font-mono text-xs">
            Subject: {rendered.subject}
          </DialogDescription>
        </DialogHeader>

        {/* Controls & quality bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border/70 py-2">
          <div
            className="inline-flex rounded-md border border-border bg-muted/40 p-0.5 font-mono text-xs"
            role="group"
            aria-label="Email preview viewport"
          >
            {(
              [
                ["desktop", "Desktop", Monitor],
                ["mobile", "Mobile", Smartphone],
                ["text", "Plain Text", FileText],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "inline-flex items-center gap-1 rounded px-2 py-1 transition-colors",
                  tab === id
                    ? "bg-background text-foreground shadow-sm font-semibold"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-3 w-3" aria-hidden />
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {(rendered.byteLength / 1024).toFixed(1)} KB · {passedChecks}/{rendered.checks.length} checks
            </span>
            {session?.user?.email && !subscribed && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={subscribing}
                onClick={() => void handleSubscribeWeekly()}
                className="h-7 font-mono text-xs"
              >
                {subscribing ? (
                  <LoaderCircle className="mr-1.5 h-3 w-3 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-1.5 h-3 w-3" />
                )}
                Subscribe Weekly
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={sending || !session?.user?.email}
              onClick={() => void handleSendNow()}
              className="h-7 font-mono text-xs"
            >
              {sending ? (
                <LoaderCircle className="mr-1.5 h-3 w-3 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-3 w-3" />
              )}
              {session?.user?.email ? "Email Me This Brief" : "Sign in to Email"}
            </Button>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={cn(
              "rounded-md border px-3 py-2 font-mono text-xs",
              feedback.ok
                ? "border-emerald-500/40 bg-emerald-500/10 text-foreground"
                : "border-destructive/40 bg-destructive/10 text-destructive",
            )}
          >
            {feedback.text}
          </div>
        )}

        {/* Sandboxed email preview canvas */}
        <div className="flex-1 min-h-[380px] overflow-auto rounded-lg border border-border bg-[#0d0d0d] p-3 flex justify-center">
          {tab === "text" ? (
            <pre className="w-full whitespace-pre-wrap font-mono text-xs text-[#e8deb5] leading-relaxed p-2">
              {rendered.text}
            </pre>
          ) : (
            <iframe
              title="Portfolio short-exposure digest preview"
              sandbox=""
              srcDoc={rendered.html}
              className={cn(
                "h-[460px] rounded border border-[#352e27] bg-[#0d0d0d] transition-all",
                tab === "mobile" ? "w-[375px]" : "w-full max-w-[620px]",
              )}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
