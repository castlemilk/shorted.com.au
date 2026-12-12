import Link from "next/link";
import { Bell, FileText, Rss } from "lucide-react";
import { DigestOptInForm } from "./digest-opt-in-form";

interface DigestSubscribeStripProps {
  context?: "pulse" | "digest" | "calculators" | "templates";
}

export function DigestSubscribeStrip({
  context = "pulse",
}: DigestSubscribeStripProps) {
  const headline =
    context === "calculators"
      ? "Get the top ASX short-squeeze setups in your inbox every Sunday"
      : context === "templates"
        ? "Pair your research desks with the Weekly ASX Short-Squeeze Digest"
        : context === "digest"
          ? "Never miss the next Weekly Short-Squeeze Digest"
          : "Get weekly ASX short-flow shifts delivered every Sunday AEST";

  return (
    <section
      aria-label="Weekly Short-Squeeze Digest Signup"
      className="rounded-xl border border-primary/20 bg-primary/5 p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
            Weekly Short-Squeeze Digest · Free ASX Briefing
          </p>
          <h2 className="text-base font-semibold text-foreground">{headline}</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Top 5 short builders, top 5 short covering moves, highest squeeze-score
            battlegrounds, and sector concentration — compiled directly from
            official ASIC T+4 reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {context !== "digest" && (
            <Link
              href="/pulse/digest"
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 font-medium text-foreground hover:bg-accent transition-colors"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden />
              Preview issue
            </Link>
          )}
          <Link
            href="/alerts"
            prefetch={false}
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 font-medium text-foreground hover:bg-accent transition-colors"
          >
            <Bell className="h-3.5 w-3.5" aria-hidden />
            Custom alerts
          </Link>
          <a
            href="/pulse/rss.xml"
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 font-medium text-foreground hover:bg-accent transition-colors"
          >
            <Rss className="h-3.5 w-3.5" aria-hidden />
            RSS
          </a>
        </div>
      </div>

      <DigestOptInForm source={context} className="max-w-xl" />
    </section>
  );
}
