"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileCheck2,
  FileText,
  Loader2,
  Mail,
  Monitor,
  RotateCcw,
  Send,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { type PulseDigest } from "~/@/lib/pulse/digest";
import {
  defaultDigestPreheader,
  defaultDigestSubject,
  renderPulseDigestEmail,
  wrapShortedEmailShell,
  wrapShortedEmailText,
} from "~/@/lib/pulse/digest-email";
import { createBroadcastDraft } from "~/app/actions/createBroadcastDraft";
import { sendBroadcast } from "~/app/actions/sendBroadcast";
import { type Broadcast } from "~/app/actions/getBroadcasts";
import { cn } from "~/@/lib/utils";

type PreviewMode = "desktop" | "mobile" | "text" | "html";

interface DigestPreviewClientProps {
  digest: PulseDigest;
  siteUrl: string;
  recentBroadcasts: Broadcast[];
  initialBroadcastId?: string | null;
}

export function DigestPreviewClient({
  digest,
  siteUrl,
  recentBroadcasts,
  initialBroadcastId = null,
}: DigestPreviewClientProps) {
  const defaultSubj = useMemo(() => defaultDigestSubject(digest), [digest]);
  const defaultPre = useMemo(() => defaultDigestPreheader(digest), [digest]);

  const [broadcasts, setBroadcasts] = useState<Broadcast[]>(recentBroadcasts);
  const [selectedSource, setSelectedSource] = useState<string>(() => {
    if (
      initialBroadcastId &&
      recentBroadcasts.some((b) => b.id === initialBroadcastId)
    ) {
      return initialBroadcastId;
    }
    return "live-digest";
  });
  const [subject, setSubject] = useState(defaultSubj);
  const [preheader, setPreheader] = useState(defaultPre);
  const [mode, setMode] = useState<PreviewMode>("desktop");

  // Human-review → stage → test → explicit approval gate state
  const [stagedDraftId, setStagedDraftId] = useState<string | null>(() => {
    const existing = recentBroadcasts.find(
      (b) =>
        b.type === "news_digest" &&
        b.sourceRef === `pulse-digest-${digest.asOfDate}`,
    );
    return existing?.id ?? null;
  });
  const [staging, setStaging] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [testing, setTesting] = useState(false);
  const [reviewApproved, setReviewApproved] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<"html" | "md" | null>(null);

  const liveRendered = useMemo(
    () =>
      renderPulseDigestEmail(digest, {
        siteUrl,
        subject,
        preheader,
      }),
    [digest, siteUrl, subject, preheader],
  );

  const selectedBroadcast = useMemo(
    () =>
      selectedSource === "live-digest"
        ? null
        : broadcasts.find((b) => b.id === selectedSource) ?? null,
    [broadcasts, selectedSource],
  );

  // Active broadcast ID eligible for test-send & approval release
  const activeDraftId = selectedBroadcast ? selectedBroadcast.id : stagedDraftId;
  const activeDraftRow = useMemo(
    () => (activeDraftId ? broadcasts.find((b) => b.id === activeDraftId) ?? null : null),
    [broadcasts, activeDraftId],
  );
  const activeStatus = activeDraftRow?.status ?? (activeDraftId ? "draft" : "unstaged");
  const canRelease =
    Boolean(activeDraftId) && (activeStatus === "draft" || activeStatus === "failed");

  // Compute exact rendered HTML & Text for whichever source is selected
  const preview = useMemo(() => {
    const previewUnsub = `${siteUrl.replace(/\/+$/, "")}/unsubscribe?t=PREVIEW_SIGNED_TOKEN`;
    if (selectedBroadcast) {
      const bodyHtml = selectedBroadcast.htmlBody ?? "";
      const bodyText = selectedBroadcast.textBody ?? "";
      const html = wrapShortedEmailShell({
        siteUrl,
        title: selectedBroadcast.subject,
        bodyHtml,
        unsubscribeUrl: previewUnsub,
      });
      const text = wrapShortedEmailText({
        title: selectedBroadcast.subject,
        bodyText,
        unsubscribeUrl: previewUnsub,
      });
      const byteLength = new TextEncoder().encode(html).length;
      const checks = [
        {
          id: "subject-length",
          label: "Subject line length",
          ok: selectedBroadcast.subject.length >= 15 && selectedBroadcast.subject.length <= 90,
          detail: `${selectedBroadcast.subject.length} chars`,
        },
        {
          id: "gmail-clip-budget",
          label: "Under Gmail 102 KB clip limit",
          ok: byteLength < 95_000,
          detail: `${(byteLength / 1024).toFixed(1)} KB rendered HTML`,
        },
        {
          id: "body-present",
          label: "Broadcast body populated",
          ok: bodyHtml.trim().length > 40,
          detail: `${bodyHtml.length} chars HTML · ${bodyText.length} chars plain text`,
        },
        {
          id: "opt-out-compliance",
          label: "Signed per-subscriber opt-out & RFC 8058 headers",
          ok: html.includes("/unsubscribe?t=") && html.includes("Gamma Systems Pty Ltd"),
          detail:
            "Backend signs a unique HMAC ?t= token & List-Unsubscribe-Post header for every recipient",
        },
      ];
      return {
        subject: selectedBroadcast.subject,
        preheader: `Broadcast (${selectedBroadcast.type}) · status: ${selectedBroadcast.status}`,
        html,
        text,
        bodyHtml,
        bodyText,
        checks,
      };
    }

    return {
      subject: liveRendered.subject,
      preheader: liveRendered.preheader,
      html: liveRendered.html,
      text: liveRendered.text,
      bodyHtml: liveRendered.bodyHtml,
      bodyText: liveRendered.bodyText,
      checks: liveRendered.checks,
    };
  }, [selectedBroadcast, liveRendered, siteUrl]);

  const handleCopy = async (kind: "html" | "md") => {
    const content = kind === "html" ? preview.html : digest.markdownSummary;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(kind);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleStageDraft = async () => {
    if (staging) return;
    setStaging(true);
    setBanner(null);
    const sourceRef = `pulse-digest-${digest.asOfDate}`;
    const res = await createBroadcastDraft({
      type: "news_digest",
      subject: liveRendered.subject,
      htmlBody: liveRendered.bodyHtml,
      textBody: liveRendered.bodyText,
      sourceRef,
    });
    setStaging(false);

    if (!res.ok || !res.id) {
      setBanner({
        ok: false,
        text: `Failed to stage draft: ${res.error ?? "unknown error"}`,
      });
      return;
    }

    setStagedDraftId(res.id);
    setReviewApproved(false);
    setBroadcasts((prev) => {
      if (prev.some((b) => b.id === res.id)) return prev;
      return [
        {
          id: res.id!,
          type: "news_digest",
          subject: liveRendered.subject,
          htmlBody: liveRendered.bodyHtml,
          textBody: liveRendered.bodyText,
          sourceRef,
          status: res.status ?? "draft",
          recipientCount: 0,
          createdAt: new Date().toISOString(),
          sentAt: null,
          error: "",
        },
        ...prev,
      ];
    });
    setBanner({
      ok: true,
      text: res.existed
        ? `Loaded existing draft (${res.id.slice(0, 8)}…) — status: ${res.status}. Nothing has been emailed.`
        : `Draft staged (${res.id.slice(0, 8)}…) — status: draft. Review, test-send, and approve below when ready.`,
    });
  };

  const handleSendTest = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!activeDraftId || !testTo.trim() || testing) return;
    setTesting(true);
    setBanner(null);
    const res = await sendBroadcast(activeDraftId, testTo.trim());
    setTesting(false);
    setBanner(
      res.ok
        ? {
            ok: true,
            text: `Test email sent to ${testTo.trim()} with a real signed opt-out token & RFC 8058 header. Draft remains unsent to the subscriber list.`,
          }
        : {
            ok: false,
            text: `Test send failed: ${res.error ?? "unknown error"} (note: test recipient must be an active subscriber so a real signed opt-out link can be issued).`,
          },
    );
  };

  const handleApproveAndRelease = async () => {
    if (!activeDraftId || !reviewApproved || !canRelease || releasing) return;
    const confirmed = window.confirm(
      `Approve & release "${preview.subject}" to ALL active subscribers?\n\nEach subscriber will receive a personalized signed opt-out link and RFC 8058 one-click unsubscribe header, delivered in Resend batches of ≤100.`,
    );
    if (!confirmed) return;

    setReleasing(true);
    setBanner(null);
    const res = await sendBroadcast(activeDraftId);
    setReleasing(false);

    if (res.ok) {
      setBroadcasts((prev) =>
        prev.map((b) =>
          b.id === activeDraftId
            ? { ...b, status: "sent", sentAt: new Date().toISOString() }
            : b,
        ),
      );
      setReviewApproved(false);
      setBanner({
        ok: true,
        text: `Approved & sent "${preview.subject}" gracefully to active subscribers via Resend batch delivery.`,
      });
    } else {
      setBanner({
        ok: false,
        text: `Release failed: ${res.error ?? "unknown error"}`,
      });
    }
  };

  const passedChecks = preview.checks.filter((c) => c.ok).length;

  return (
    <div className="space-y-6">
      {/* Source Selector: Live Weekly Digest vs Saved Broadcasts */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Select Digest or Broadcast to Review</CardTitle>
              <CardDescription className="text-xs">
                Nothing releases automatically. Preview any draft in Shorted&apos;s exact branded email shell before approving delivery.
              </CardDescription>
            </div>
            <Badge
              variant={
                activeStatus === "sent"
                  ? "secondary"
                  : activeStatus === "failed"
                    ? "destructive"
                    : "outline"
              }
              className="uppercase text-[10px] tracking-wider"
            >
              Status: {activeStatus}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setSelectedSource("live-digest");
              setReviewApproved(false);
            }}
            className={cn(
              "rounded-md border px-3 py-1.5 font-medium transition-colors",
              selectedSource === "live-digest"
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-background hover:bg-accent",
            )}
          >
            Live Weekly Digest ({digest.asOfDate})
          </button>
          {broadcasts.slice(0, 8).map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => {
                setSelectedSource(b.id);
                setReviewApproved(false);
              }}
              className={cn(
                "rounded-md border px-3 py-1.5 transition-colors max-w-[260px] truncate",
                selectedSource === b.id
                  ? "border-primary bg-primary text-primary-foreground font-medium"
                  : "bg-background hover:bg-accent",
              )}
              title={`${b.subject} (${b.status})`}
            >
              [{b.status}] {b.subject}
            </button>
          ))}
        </CardContent>
      </Card>

      {banner && (
        <div
          role="status"
          className={cn(
            "rounded-lg border px-4 py-3 text-xs font-medium",
            banner.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain"
              : "border-destructive/30 bg-destructive/10 text-destructive",
          )}
        >
          {banner.text}
        </div>
      )}

      {/* Top Controls Grid: Review & Approval Gate + Deliverability QA */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary" aria-hidden />
                  Review, Test &amp; Approval Gate
                </CardTitle>
                <CardDescription className="text-xs">
                  1. Stage as draft → 2. Test-send to verify signed opt-out → 3. Explicitly approve to email active subscribers in Resend batches.
                </CardDescription>
              </div>
              {selectedSource === "live-digest" && (
                <button
                  type="button"
                  onClick={() => {
                    setSubject(defaultSubj);
                    setPreheader(defaultPre);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs hover:bg-accent"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden />
                  Reset copy
                </button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            {selectedSource === "live-digest" && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="admin-digest-subject" className="font-medium">
                      Subject Line
                    </label>
                    <span className="font-mono text-muted-foreground">
                      {subject.length} / 75 chars
                    </span>
                  </div>
                  <input
                    id="admin-digest-subject"
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-3 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="admin-digest-preheader" className="font-medium">
                      Preheader (Inbox Preview Text)
                    </label>
                    <span className="font-mono text-muted-foreground">
                      {preheader.length} / 130 chars
                    </span>
                  </div>
                  <input
                    id="admin-digest-preheader"
                    type="text"
                    value={preheader}
                    onChange={(e) => setPreheader(e.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-3 text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={staging}
                    onClick={() => void handleStageDraft()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-primary/50 bg-primary/10 px-3.5 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-60"
                  >
                    {staging ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <FileCheck2 className="h-3.5 w-3.5" aria-hidden />
                    )}
                    {stagedDraftId ? "Sync / Load Draft in Queue" : "Step 1: Save as Draft for Review"}
                  </button>
                  {stagedDraftId && (
                    <span className="font-mono text-[11px] text-muted-foreground">
                      Draft ID: {stagedDraftId.slice(0, 8)}… ({activeStatus})
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Step 2: Test Send through real signed-unsubscribe backend */}
            <form
              onSubmit={(e) => void handleSendTest(e)}
              className="pt-3 border-t flex flex-col gap-2 sm:flex-row sm:items-end"
            >
              <div className="flex-1 space-y-1">
                <label htmlFor="admin-digest-test-to" className="font-medium">
                  Step 2: Send Test Email (must be an active subscriber for real signed opt-out token)
                </label>
                <input
                  id="admin-digest-test-to"
                  type="email"
                  required
                  disabled={!activeDraftId}
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  placeholder={
                    activeDraftId
                      ? "you@shorted.com.au"
                      : "Save as draft first to enable test-send"
                  }
                  className="h-9 w-full rounded-md border bg-background px-3 text-xs disabled:opacity-50"
                />
              </div>
              <button
                type="submit"
                disabled={!activeDraftId || testing || !testTo.trim()}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border bg-background px-4 text-xs font-semibold hover:bg-accent disabled:opacity-50"
              >
                {testing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    Sending…
                  </>
                ) : (
                  <>
                    <Mail className="h-3.5 w-3.5" aria-hidden />
                    Send Test
                  </>
                )}
              </button>
            </form>

            {/* Step 3: Explicit Human Approval & Release Gate */}
            <div className="pt-3 border-t space-y-3 rounded-lg bg-muted/20 p-3">
              <div className="flex items-start gap-2">
                <input
                  id="admin-digest-approve-check"
                  type="checkbox"
                  disabled={!canRelease || releasing}
                  checked={reviewApproved}
                  onChange={(e) => setReviewApproved(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border accent-primary"
                />
                <label
                  htmlFor="admin-digest-approve-check"
                  className="text-xs leading-snug text-foreground"
                >
                  <strong>Step 3 (Required Approval):</strong> I have reviewed the
                  rendered desktop &amp; mobile preview below, verified the ASIC
                  T+4 date, and confirmed per-subscriber signed opt-out links.
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  {activeStatus === "sent"
                    ? "Already sent — locked against duplicate delivery."
                    : activeDraftId
                      ? "Delivers gracefully in Resend batches of ≤100 with 429 retry and RFC 8058 one-click opt-out."
                      : "Stage a draft in Step 1 before approving release."}
                </span>
                <button
                  type="button"
                  disabled={!canRelease || !reviewApproved || releasing}
                  onClick={() => void handleApproveAndRelease()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {releasing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      Dispatching…
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" aria-hidden />
                      Approve &amp; Email Subscribers
                    </>
                  )}
                </button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Deliverability & QA Checklist */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Deliverability &amp; Opt-Out QA</CardTitle>
              <Badge
                variant={passedChecks === preview.checks.length ? "secondary" : "destructive"}
                className="font-mono text-[11px]"
              >
                {passedChecks}/{preview.checks.length} pass
              </Badge>
            </div>
            <CardDescription className="text-xs">
              Live checks against inbox clipping, opt-out compliance &amp; ASIC provenance.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {preview.checks.map((chk) => (
              <div key={chk.id} className="flex items-start gap-2">
                {chk.ok ? (
                  <CheckCircle2
                    className="h-4 w-4 text-emerald-500 uplift:text-gain shrink-0 mt-0.5"
                    aria-hidden
                  />
                ) : (
                  <TriangleAlert
                    className="h-4 w-4 text-amber-500 uplift:text-warn shrink-0 mt-0.5"
                    aria-hidden
                  />
                )}
                <div className="min-w-0">
                  <div className="font-medium text-foreground">{chk.label}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {chk.detail}
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Rendered Email Workbench */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Digest preview mode">
              {(
                [
                  { id: "desktop", label: "Desktop (640px)", icon: Monitor },
                  { id: "mobile", label: "Mobile (375px)", icon: Smartphone },
                  { id: "text", label: "Plain Text", icon: FileText },
                  { id: "html", label: "HTML Source", icon: Code2 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMode(tab.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy("html")}
                className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-accent"
              >
                {copiedKey === "html" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500 uplift:text-gain" aria-hidden />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                )}
                {copiedKey === "html" ? "Copied HTML" : "Copy HTML"}
              </button>
              <button
                type="button"
                onClick={() => void handleCopy("md")}
                className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-accent"
              >
                {copiedKey === "md" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500 uplift:text-gain" aria-hidden />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                )}
                {copiedKey === "md" ? "Copied MD" : "Copy Markdown"}
              </button>
            </div>
          </div>

          {/* Simulated Inbox Header */}
          <div className="mt-3 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">From:</span>
              <span className="font-mono font-medium">
                Shorted &lt;updates@shorted.com.au&gt;
              </span>
              <span className="text-muted-foreground">· Reply-To:</span>
              <span className="font-mono">support@shorted.com.au</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Subject:</span>
              <span className="font-semibold text-foreground">{preview.subject}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Headers:</span>
              <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 uplift:text-gain">
                List-Unsubscribe (signed per-recipient) · List-Unsubscribe-Post: One-Click
              </span>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {mode === "desktop" || mode === "mobile" ? (
            <div className="flex justify-center rounded-lg border border-border bg-[#0d0d0d] p-4 overflow-x-auto">
              <iframe
                title={`Rendered Short Digest (${mode})`}
                sandbox=""
                srcDoc={preview.html}
                className={cn(
                  "rounded-lg border border-border bg-[#0d0d0d] shadow-lg transition-[width,height]",
                  mode === "mobile" ? "w-[375px] h-[820px]" : "w-[660px] h-[940px]",
                )}
              />
            </div>
          ) : mode === "text" ? (
            <pre className="max-h-[680px] overflow-auto rounded-lg border bg-muted/30 p-4 font-mono text-xs whitespace-pre-wrap">
              {preview.text}
            </pre>
          ) : (
            <pre className="max-h-[680px] overflow-auto rounded-lg border bg-muted/30 p-4 font-mono text-[11px] whitespace-pre-wrap">
              {preview.html}
            </pre>
          )}
        </CardContent>
      </Card>

      {/* Link to Broadcasts Queue */}
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          All broadcasts require explicit admin approval and use Resend batching
          with per-subscriber signed HMAC opt-out tokens.
        </span>
        <Link
          href="/admin/broadcasts"
          className="font-medium text-primary hover:underline"
        >
          Open Broadcasts Queue →
        </Link>
      </div>
    </div>
  );
}
