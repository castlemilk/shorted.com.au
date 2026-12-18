import Link from "next/link";
import { Bell, Briefcase, FileText, Rss } from "lucide-react";
import type { DigestSource } from "./digest-opt-in-form";
import { DigestOptInFormLazy } from "./digest-opt-in-lazy";

interface DigestSubscribeStripProps {
  context?: DigestSource;
  stockCode?: string;
  className?: string;
}

const HEADLINE_BY_CONTEXT: Record<DigestSource, string> = {
  pulse: "Get weekly ASX short-flow shifts delivered every Sunday AEST",
  digest: "Never miss the next Weekly Short-Squeeze Digest",
  alerts: "Start free with our Sunday ASX Short-Squeeze Digest",
  calculators: "Get the top ASX short-squeeze setups in your inbox every Sunday",
  templates: "Pair your research desks with the Weekly ASX Short-Squeeze Digest",
  stock: "Track weekly ASX short builders, covering and squeeze setups",
  top: "Get the biggest weekly movers from the Top 100 every Sunday AEST",
  compare: "Follow ASX peer short-interest shifts in one Sunday briefing",
  blog: "Get data-backed ASX short-selling briefings every Sunday AEST",
  learn: "Put ASX short-interest research into practice with our Sunday briefing",
  market: "Get a weekly recap of daily ASIC short-position shifts every Sunday",
  divergence: "Catch short-interest vs register divergences every Sunday AEST",
  backtest: "Get weekly high-conviction short-squeeze setups to backtest",
  screener: "Get our top weekly short-squeeze screen results by email",
  traders: "Follow weekly ASX short-interest and ownership shifts by email",
  features: "Pair custom ASX dashboards with the Sunday Short-Squeeze Digest",
};

export function DigestSubscribeStrip({
  context = "pulse",
  stockCode,
  className,
}: DigestSubscribeStripProps) {
  const headline = stockCode
    ? `Track ${stockCode.toUpperCase()} and the biggest ASX short shifts every Sunday`
    : HEADLINE_BY_CONTEXT[context];
  const alertHref = stockCode
    ? `/alerts?stock=${encodeURIComponent(stockCode.toUpperCase())}`
    : "/alerts";

  return (
    <section
      aria-label="Weekly Short-Squeeze Digest Signup"
      className={`rounded-xl border border-primary/20 bg-primary/5 p-5 space-y-4${className ? ` ${className}` : ""}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
            Weekly Short-Squeeze Digest · Free ASX Briefing
          </p>
          <h2 className="text-base font-semibold text-foreground">{headline}</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Top 5 short builders, top 5 short covering moves, highest squeeze-score
            battlegrounds, and sector concentration, compiled directly from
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
            href="/portfolio"
            prefetch={false}
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 font-medium text-foreground hover:bg-accent transition-colors"
          >
            <Briefcase className="h-3.5 w-3.5" aria-hidden />
            Portfolio digest
          </Link>
          {context !== "alerts" && (
            <Link
              href={alertHref}
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 font-medium text-foreground hover:bg-accent transition-colors"
            >
              <Bell className="h-3.5 w-3.5" aria-hidden />
              {stockCode ? `Alert on ${stockCode.toUpperCase()}` : "Custom alerts"}
            </Link>
          )}
          <a
            href="/pulse/rss.xml"
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 font-medium text-foreground hover:bg-accent transition-colors"
          >
            <Rss className="h-3.5 w-3.5" aria-hidden />
            RSS
          </a>
        </div>
      </div>

      <DigestOptInFormLazy source={context} className="max-w-xl" />
    </section>
  );
}
