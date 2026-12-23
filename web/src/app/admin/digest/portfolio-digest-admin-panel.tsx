"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Mail,
  Monitor,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  FileText,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "~/@/lib/utils";

interface SubscriberRow {
  userId: string;
  email: string;
  recipientName: string | null;
  holdingsCount: number;
  symbols: string[];
  lastSentAt: string | null;
  updatedAt: string;
}

interface PreviewPayload {
  userId: string;
  email: string;
  subject: string;
  preheader: string;
  html: string;
  text: string;
  checks: Array<{ id: string; label: string; ok: boolean; detail: string }>;
  exposuresCount: number;
}

interface QueueResponse {
  count: number;
  subscribers: SubscriberRow[];
  preview: PreviewPayload | null;
  error?: string;
}

export function PortfolioDigestAdminPanel() {
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<QueueResponse | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [viewMode, setViewMode] = useState<"desktop" | "mobile" | "text">("desktop");
  const [testTo, setTestTo] = useState("");
  const [testing, setTesting] = useState(false);
  const [approved, setApproved] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const loadQueue = useCallback(async (previewUserId?: string) => {
    setLoading(true);
    setBanner(null);
    try {
      const qs = previewUserId
        ? `?previewUserId=${encodeURIComponent(previewUserId)}`
        : "";
      const res = await fetch(`/api/admin/portfolio-digest${qs}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as QueueResponse;
      if (!res.ok) {
        setBanner({
          ok: false,
          text: data.error ?? `Failed to load queue (HTTP ${res.status}).`,
        });
        setQueue(null);
      } else {
        setQueue(data);
        if (data.preview?.userId) setSelectedUserId(data.preview.userId);
      }
    } catch {
      setBanner({
        ok: false,
        text: "Network error while loading portfolio digest queue.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleTestSend = async () => {
    if (!selectedUserId || !testTo.trim()) return;
    setTesting(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/portfolio-digest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test",
          userId: selectedUserId,
          testTo: testTo.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        sentTo?: string;
        error?: string;
      };
      if (res.ok && data.ok) {
        setBanner({
          ok: true,
          text: `Sent test portfolio digest to ${data.sentTo ?? testTo.trim()}.`,
        });
      } else {
        setBanner({
          ok: false,
          text: data.error ?? `Test send failed (HTTP ${res.status}).`,
        });
      }
    } catch {
      setBanner({ ok: false, text: "Network error during test send." });
    } finally {
      setTesting(false);
    }
  };

  const handleRelease = async () => {
    if (!approved) return;
    setReleasing(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/portfolio-digest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "release", approved: true }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        attempted?: number;
        sent?: number;
        failed?: number;
        error?: string;
      };
      if (res.ok && data.ok) {
        setApproved(false);
        setBanner({
          ok: true,
          text: `Released weekly portfolio digests: ${data.sent ?? 0}/${data.attempted ?? 0} sent (${data.failed ?? 0} failed).`,
        });
        void loadQueue(selectedUserId || undefined);
      } else {
        setBanner({
          ok: false,
          text: data.error ?? `Release failed (HTTP ${res.status}).`,
        });
      }
    } catch {
      setBanner({ ok: false, text: "Network error during batch release." });
    } finally {
      setReleasing(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Mail className="h-4 w-4 text-primary" aria-hidden />
            Personalised Portfolio Digest Queue
            {queue && (
              <Badge variant="secondary" className="font-mono text-xs">
                {queue.count} active
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            Review live hydrated portfolio briefs and explicitly approve before
            dispatching personalised weekly emails. Every email includes a
            working RFC 8058 1-click unsubscribe link.
          </CardDescription>
        </div>
        <button
          type="button"
          onClick={() => void loadQueue(selectedUserId || undefined)}
          disabled={loading}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium hover:bg-accent disabled:opacity-50"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          Refresh queue
        </button>
      </CardHeader>

      <CardContent className="space-y-4">
        {banner && (
          <div
            role="status"
            className={cn(
              "rounded-md border px-3 py-2 text-xs font-mono",
              banner.ok
                ? "border-emerald-500/40 bg-emerald-500/10 uplift:border-gain/40 uplift:bg-gain/10 text-foreground"
                : "border-destructive/40 bg-destructive/10 text-destructive",
            )}
          >
            {banner.text}
          </div>
        )}

        {loading && !queue ? (
          <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading persisted portfolio digest subscribers...
          </div>
        ) : !queue || queue.count === 0 ? (
          <p className="rounded-md border bg-muted/20 p-6 text-center text-sm text-muted-foreground">
            No active weekly portfolio digest subscribers yet. Signed-in users
            can opt in from /portfolio.
          </p>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
              <div className="space-y-1">
                <label
                  htmlFor="admin-portfolio-preview-select"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Inspect subscriber brief
                </label>
                <select
                  id="admin-portfolio-preview-select"
                  value={selectedUserId}
                  onChange={(e) => {
                    setSelectedUserId(e.target.value);
                    void loadQueue(e.target.value);
                  }}
                  className="h-9 w-full rounded-md border bg-background px-2.5 text-xs font-mono"
                >
                  {queue.subscribers.map((s) => (
                    <option key={s.userId} value={s.userId}>
                      {s.email} · {s.holdingsCount} holdings (
                      {s.symbols.slice(0, 4).join(", ")}
                      {s.symbols.length > 4 ? "..." : ""})
                      {s.lastSentAt
                        ? ` · last sent ${s.lastSentAt.slice(0, 10)}`
                        : " · never sent"}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="email"
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  placeholder="test@shorted.com.au"
                  aria-label="Test email recipient"
                  className="h-9 w-48 rounded-md border bg-background px-2.5 text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={testing || !testTo.trim() || !selectedUserId}
                  onClick={() => void handleTestSend()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent disabled:opacity-50"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Send test
                </button>
              </div>
            </div>

            {queue.preview && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="inline-flex rounded-md border bg-muted/40 p-0.5 font-mono">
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
                        onClick={() => setViewMode(id)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-2 py-1",
                          viewMode === id
                            ? "bg-background font-semibold text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Icon className="h-3 w-3" aria-hidden />
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
                    <span>Subject: {queue.preview.subject}</span>
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 uplift:text-gain">
                      <CheckCircle2 className="h-3 w-3" />
                      {queue.preview.checks.filter((c) => c.ok).length}/
                      {queue.preview.checks.length} checks
                    </span>
                  </div>
                </div>

                <div className="flex justify-center overflow-auto rounded-lg border bg-[#0d0d0d] p-3">
                  {viewMode === "text" ? (
                    <pre className="w-full whitespace-pre-wrap p-2 font-mono text-xs leading-relaxed text-[#e8deb5]">
                      {queue.preview.text}
                    </pre>
                  ) : (
                    <iframe
                      title="Admin portfolio digest preview"
                      sandbox=""
                      srcDoc={queue.preview.html}
                      className={cn(
                        "h-[440px] rounded border border-[#352e27] bg-[#0d0d0d] transition-all",
                        viewMode === "mobile"
                          ? "w-[375px]"
                          : "w-full max-w-[620px]",
                      )}
                    />
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 uplift:border-warn/30 uplift:bg-warn/5 p-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={approved}
                  onChange={(e) => setApproved(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                <ShieldCheck className="h-4 w-4 text-amber-600 dark:text-amber-400 uplift:text-warn" />
                <span>
                  I have reviewed the live portfolio digest preview and approve
                  sending to {queue.count} opted-in subscriber
                  {queue.count === 1 ? "" : "s"}.
                </span>
              </label>
              <button
                type="button"
                disabled={!approved || releasing}
                onClick={() => void handleRelease()}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {releasing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Approve &amp; Release ({queue.count})
              </button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
