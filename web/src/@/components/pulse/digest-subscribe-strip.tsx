import Link from "next/link";
import { Bell, FileText, Rss } from "lucide-react";

interface DigestSubscribeStripProps {
  context?: "pulse" | "calculators" | "templates";
}

export function DigestSubscribeStrip({
  context = "pulse",
}: DigestSubscribeStripProps) {
  const headline =
    context === "calculators"
      ? "Track these ASX short-squeeze moves automatically"
      : context === "templates"
        ? "Get the weekly ASX Short-Squeeze Digest alongside your desks"
        : "Stay ahead of ASX short-flow shifts without checking daily";

  return (
    <section
      aria-label="Short-Squeeze Digest and Alerts"
      className="rounded-xl border border-primary/20 bg-primary/5 p-5 flex flex-wrap items-center justify-between gap-4"
    >
      <div className="max-w-2xl space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
          Weekly Short-Squeeze Digest &amp; Real-Time Triggers
        </p>
        <h2 className="text-base font-semibold text-foreground">{headline}</h2>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Read the condensed ASX Short-Flow Digest, subscribe via RSS 2.0 in your
          reader or Slack/Discord channel, or configure custom threshold alerts on
          any ticker.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/pulse/digest"
          prefetch={false}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <FileText className="h-3.5 w-3.5" aria-hidden />
          Read Weekly Digest
        </Link>
        <Link
          href="/alerts"
          prefetch={false}
          className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-accent transition-colors"
        >
          <Bell className="h-3.5 w-3.5" aria-hidden />
          Configure Alerts
        </Link>
        <a
          href="/pulse/rss.xml"
          className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-accent transition-colors"
        >
          <Rss className="h-3.5 w-3.5" aria-hidden />
          RSS Feed
        </a>
      </div>
    </section>
  );
}
