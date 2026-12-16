"use client";

import React, { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { Check, CodeXml, Copy, Download, FileCode, Pin, Share2 } from "lucide-react";

import { cn } from "~/@/lib/utils";
import { sydneyDay, type ChartAnchor } from "~/@/components/charts/chart-anchor";
import {
  MAX_CHART_NOTE_LENGTH,
  sanitizeChartNote,
  type ChartShareAnnotation,
} from "~/@/lib/embed/chart-annotation";
import {
  DEFAULT_CHART_PERIOD,
  DEFAULT_CHART_VIEW,
  embedNoun,
  researchPacketUrl,
  type EmbedTarget,
} from "~/@/lib/embed/snippet";
import {
  buildShareKit,
  isShareChannelId,
  type ShareChannel,
  type ShareChannelId,
} from "~/@/lib/embed/share";
import { BrandGlyph, isBrandGlyphId } from "~/@/components/ui/brand-glyphs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/@/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "~/@/components/ui/tabs";

export interface EmbedDialogContentProps {
  target: EmbedTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The channel a visitor picked last, so a regular sharer lands on theirs. */
const CHANNEL_KEY = "shorted:share-channel";

function readChannel(): ShareChannelId {
  try {
    const v = window.localStorage.getItem(CHANNEL_KEY);
    if (isShareChannelId(v)) return v;
  } catch {
    // storage blocked (private window, sandboxed frame): use the default
  }
  return "discord";
}

function writeChannel(id: ShareChannelId) {
  try {
    window.localStorage.setItem(CHANNEL_KEY, id);
  } catch {
    // not remembered; nothing else depends on it
  }
}

/**
 * The share page and its image live on this origin, but the kit's URLs are
 * absolute (they are pasted elsewhere). Load the preview, and download the
 * image, from the origin serving this page, so a preview deployment or a
 * local build shows its own render and `download` stays same-origin.
 */
function sameOrigin(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

function ChannelIcon({ id }: { id: ShareChannelId }) {
  if (isBrandGlyphId(id)) return <BrandGlyph id={id} />;
  if (id === "markdown")
    return <FileCode aria-hidden className="h-3.5 w-3.5" />;
  return <CodeXml aria-hidden className="h-3.5 w-3.5" />;
}

/** A labelled copy button that says when it worked. */
const CopyAction = forwardRef<
  HTMLButtonElement,
  { value: string; label?: string; className?: string }
>(function CopyAction({ value, label = "Copy", className }, ref) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(t);
  }, [state]);

  return (
    <button
      ref={ref}
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setState("copied");
        } catch {
          setState("failed");
        }
      }}
      className={cn(
        "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium transition-colors hover:bg-muted",
        "[@media(pointer:coarse)]:min-h-11",
        className,
      )}
    >
      {state === "copied" ? (
        <Check aria-hidden className="h-3.5 w-3.5" />
      ) : (
        <Copy aria-hidden className="h-3.5 w-3.5" />
      )}
      <span aria-live="polite">
        {state === "copied"
          ? "Copied"
          : state === "failed"
            ? "Select and copy"
            : label}
      </span>
    </button>
  );
});

function ChannelPanel({ channel }: { channel: ShareChannel }) {
  return (
    <div className="space-y-2">
      <div className="relative rounded-lg border bg-muted/40">
        <pre
          className={cn(
            // Wrap a long URL anywhere: an unbroken one sets the dialog's
            // min-content width, and on a phone pushed it past the screen.
            "max-h-48 overflow-auto whitespace-pre-wrap p-3 pr-24 text-foreground [overflow-wrap:anywhere]",
            channel.code
              ? "font-mono text-xs leading-relaxed"
              : "font-sans text-sm leading-relaxed",
          )}
        >
          <code>{channel.text}</code>
        </pre>
        <CopyAction value={channel.text} className="absolute right-2 top-2" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {channel.hint}
        </p>
        {channel.intent && (
          <a
            href={channel.intent.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 [@media(pointer:coarse)]:min-h-11"
          >
            <ChannelIcon id={channel.id} />
            {channel.intent.label}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
    </div>
  );
}

/**
 * The heavy half of the share affordance: Radix Dialog + Tabs.
 *
 * Split out and dynamically imported by EmbedDialog so it stays OUT of the
 * first-load bundle. Importing it eagerly cost /: +18kB, /statistics: +17kB
 * and /top: +14kB (CI bundle budget, 2026-07-28) for a button most visitors
 * never click, and the homepage budget has no headroom.
 *
 * What each channel copies, and why chat apps get a link rather than the
 * HTML snippet, lives in ~/@/lib/embed/share.
 */
export function EmbedDialogContent({
  target,
  open,
  onOpenChange,
}: EmbedDialogContentProps) {
  const isChartTarget = target.kind === "chart";
  const initialPinned = isChartTarget && Boolean(target.anchor);
  const [pinSnapshot, setPinSnapshot] = useState(initialPinned);
  const [snapshotDay, setSnapshotDay] = useState<string>(() =>
    isChartTarget && target.anchor?.day ? target.anchor.day : sydneyDay(new Date()),
  );
  const [noteInput, setNoteInput] = useState<string>(() =>
    isChartTarget ? (target.annotation?.note ?? "") : "",
  );
  const [markDate, setMarkDate] = useState<string>(() =>
    isChartTarget ? (target.annotation?.mark ?? "") : "",
  );

  const effectiveTarget = useMemo<EmbedTarget>(() => {
    if (target.kind !== "chart") return target;
    const cleanedNote = sanitizeChartNote(noteInput);
    const activeMark = markDate && (!pinSnapshot || markDate <= snapshotDay) ? markDate : undefined;
    const hasAnnotation =
      Boolean(cleanedNote) ||
      Boolean(activeMark) ||
      Boolean(target.annotation?.indicators?.length);
    const annotation: ChartShareAnnotation | undefined = hasAnnotation
      ? {
          ...(cleanedNote ? { note: cleanedNote } : {}),
          ...(activeMark ? { mark: activeMark } : {}),
          ...(target.annotation?.indicators?.length
            ? { indicators: target.annotation.indicators }
            : {}),
        }
      : undefined;
    if (!pinSnapshot) {
      return {
        kind: "chart",
        code: target.code,
        view: target.view,
        period: target.period,
        ...(annotation ? { annotation } : {}),
      };
    }
    const day = snapshotDay || sydneyDay(new Date());
    const anchor: ChartAnchor = {
      day,
      shorts:
        target.anchor?.shorts && target.anchor.shorts <= day
          ? target.anchor.shorts
          : day,
      prices:
        target.anchor?.prices && target.anchor.prices <= day
          ? target.anchor.prices
          : day,
    };
    return {
      ...target,
      anchor,
      ...(annotation ? { annotation } : {}),
    };
  }, [target, pinSnapshot, snapshotDay, noteInput, markDate]);

  const kit = useMemo(() => buildShareKit(effectiveTarget), [effectiveTarget]);
  const noun = embedNoun(effectiveTarget);
  const [channel, setChannel] = useState<ShareChannelId>("discord");
  const [canShare, setCanShare] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const copyLinkRef = useRef<HTMLButtonElement>(null);

  // Read after mount: storage and navigator.share are browser-only.
  useEffect(() => {
    setChannel(readChannel());
    setCanShare(typeof navigator !== "undefined" && "share" in navigator);
  }, []);

  useEffect(() => setImageFailed(false), [kit.imageUrl]);

  const share = async () => {
    try {
      await navigator.share({ title: kit.headline, url: kit.url });
    } catch {
      // dismissed, or the platform refused: the copy buttons remain
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // minmax(0,1fr): the grid's one column is the dialog's width, never
        // the widest unbreakable line inside it.
        className="max-h-[92dvh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto"
        // Focus the copy button, not the first field: a focused, selected
        // input raises the selection menu on a phone.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          copyLinkRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Share or embed this {noun}</DialogTitle>
          <DialogDescription>
            {kit.headline}.{" "}
            {pinSnapshot && isChartTarget
              ? "Pinned snapshot — fixed to the selected date."
              : "Live view — updates as new ASIC reports land."}
          </DialogDescription>
        </DialogHeader>

        {isChartTarget && (
          <div className="space-y-2.5 rounded-lg border bg-muted/30 px-3 py-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={pinSnapshot}
                  onChange={(e) => setPinSnapshot(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border accent-primary"
                />
                <Pin aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Pin to dated snapshot</span>
              </label>
              {pinSnapshot ? (
                <div className="flex items-center gap-2">
                  <label htmlFor="snapshot-asof-date" className="text-muted-foreground">
                    As of
                  </label>
                  <input
                    id="snapshot-asof-date"
                    type="date"
                    value={snapshotDay}
                    max={sydneyDay(new Date())}
                    onChange={(e) => {
                      if (e.target.value) setSnapshotDay(e.target.value);
                    }}
                    className="h-7 rounded border bg-background px-2 font-mono text-xs text-foreground"
                  />
                </div>
              ) : (
                <span className="text-muted-foreground">
                  Live link updates daily
                </span>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="share-public-note"
                    className="text-[11px] font-medium text-muted-foreground"
                  >
                    Public chart note (optional)
                  </label>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {noteInput.length}/{MAX_CHART_NOTE_LENGTH}
                  </span>
                </div>
                <input
                  id="share-public-note"
                  type="text"
                  maxLength={MAX_CHART_NOTE_LENGTH}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="e.g. Shorts climbed ahead of half-year guidance"
                  className="h-8 w-full rounded border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground/70"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="share-mark-date"
                  className="block text-[11px] font-medium text-muted-foreground"
                >
                  Highlight date
                </label>
                <input
                  id="share-mark-date"
                  type="date"
                  value={markDate}
                  max={pinSnapshot ? snapshotDay : sydneyDay(new Date())}
                  onChange={(e) => setMarkDate(e.target.value)}
                  className="h-8 rounded border bg-background px-2 font-mono text-xs text-foreground"
                />
              </div>
            </div>
          </div>
        )}

        {kit.imageUrl && !imageFailed && (
          <figure className="space-y-1.5">
            {/* The card a pasted link turns into: the reader sees what they send. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={sameOrigin(kit.imageUrl)}
              alt={`Preview: ${kit.headline}`}
              width={1200}
              height={630}
              loading="lazy"
              onError={() => setImageFailed(true)}
              className="aspect-[1200/630] h-auto w-full rounded-lg border bg-muted object-cover"
            />
            <figcaption className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>The preview card a pasted link shows.</span>
              {kit.imageFileName && (
                <a
                  href={sameOrigin(kit.imageUrl)}
                  download={kit.imageFileName}
                  className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 font-medium text-foreground hover:bg-muted"
                >
                  <Download aria-hidden className="h-3.5 w-3.5" />
                  Download image
                </a>
              )}
            </figcaption>
          </figure>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="share-link"
            className="text-xs font-medium text-muted-foreground"
          >
            Link
          </label>
          <div className="flex items-center gap-2">
            <input
              id="share-link"
              readOnly
              value={kit.url}
              onFocus={(e) => e.currentTarget.select()}
              className="h-9 min-w-0 flex-1 rounded-md border bg-muted/40 px-3 font-mono text-xs text-foreground [@media(pointer:coarse)]:h-11"
            />
            <CopyAction ref={copyLinkRef} value={kit.url} label="Copy link" />
            {canShare && (
              <button
                type="button"
                onClick={share}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium transition-colors hover:bg-muted [@media(pointer:coarse)]:min-h-11"
              >
                <Share2 aria-hidden className="h-3.5 w-3.5" />
                Share
              </button>
            )}
          </div>
        </div>

        <Tabs
          value={channel}
          onValueChange={(v) => {
            if (!isShareChannelId(v)) return;
            setChannel(v);
            writeChannel(v);
          }}
        >
          <TabsList
            aria-label="Where are you sharing it?"
            className="flex h-auto w-full flex-wrap justify-start gap-1"
          >
            {kit.channels.map((c) => (
              <TabsTrigger
                key={c.id}
                value={c.id}
                className="min-h-8 gap-1.5 px-2.5 text-xs [@media(pointer:coarse)]:min-h-10"
              >
                <ChannelIcon id={c.id} />
                {c.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {kit.channels.map((c) => (
            <TabsContent key={c.id} value={c.id} className="mt-3">
              <ChannelPanel channel={c} />
            </TabsContent>
          ))}
        </Tabs>

        {effectiveTarget.kind === "chart" && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
            <div className="space-y-0.5">
              <div className="font-medium text-foreground">
                Reproducible research packet
              </div>
              <div className="text-[11px] text-muted-foreground">
                Dated ASIC/ASX series with SHA-256 packet ID, cutoffs, and source attribution.
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {(["csv", "json", "markdown"] as const).map((fmt) => (
                <a
                  key={fmt}
                  href={researchPacketUrl(
                    effectiveTarget.code,
                    effectiveTarget.view ?? DEFAULT_CHART_VIEW,
                    effectiveTarget.period ?? DEFAULT_CHART_PERIOD,
                    fmt,
                    effectiveTarget.anchor,
                    effectiveTarget.annotation,
                  )}
                  className="inline-flex min-h-8 items-center gap-1 rounded-md border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <Download aria-hidden className="h-3 w-3 text-muted-foreground" />
                  {fmt === "markdown" ? "MD" : fmt.toUpperCase()}
                </a>
              ))}
            </div>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Free to share and embed. Please keep the credit to Shorted.com.au so
          readers can find the source data.
        </p>
      </DialogContent>
    </Dialog>
  );
}

export default EmbedDialogContent;
