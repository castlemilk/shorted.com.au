import { type Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Compass,
  Rss,
} from "lucide-react";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { getIndustryData } from "~/app/actions/industry/getIndustryData";
import { buildPulseDigest } from "~/@/lib/pulse/digest";
import { fetchCapitalRaisingsFeed, fetchSqueezeRadarFeed } from "~/server/radars";
import { safeExternalHref } from "@/lib/safe-external-href";
import { cn } from "~/@/lib/utils";
import { CopyDigestButton } from "./copy-digest-button";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";

export const metadata: Metadata = {
  title: "Weekly ASX Short-Squeeze & Flow Digest — ASIC T+4 Summary",
  description:
    "Weekly summary of the biggest ASX short-interest increases, reductions, crowded squeeze battlegrounds, and sector concentration from official ASIC data.",
  alternates: {
    canonical: `${siteConfig.url}/pulse/digest`,
    types: {
      "application/rss+xml": `${siteConfig.url}/pulse/rss.xml`,
    },
  },
  openGraph: {
    title: "Weekly ASX Short-Squeeze & Flow Digest | Shorted",
    description:
      "Weekly summary of ASX short building, short covering, crowded squeeze trades, and sector concentration from official ASIC T+4 data.",
    url: `${siteConfig.url}/pulse/digest`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "Weekly ASX Short-Squeeze & Flow Digest | Shorted",
    description:
      "Weekly summary of ASX short building, short covering, crowded squeeze trades, and sector concentration from official ASIC T+4 data.",
  },
};

export const revalidate = 1800;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Market Pulse", url: `${siteConfig.url}/pulse` },
  { name: "Weekly Digest", url: `${siteConfig.url}/pulse/digest` },
];

function barPct(value: number, max: number): string {
  if (!Number.isFinite(value) || max <= 0) return "8%";
  const pct = Math.max(8, Math.min(100, Math.round((value / max) * 100)));
  return `${pct}%`;
}

function squeezeTicks(score: number): number {
  if (score >= 80) return 5;
  if (score >= 65) return 4;
  if (score >= 50) return 3;
  return 2;
}

export default async function PulseDigestPage() {
  const [topData, battlegroundsResp, industries, squeezeFeed, raisingsFeed] = await Promise.all([
    getTopPageData("3m", 100).catch(() => null),
    getBattlegrounds(BattlegroundView.SQUEEZE, 10, 0).catch(() => null),
    getIndustryData().catch(() => []),
    fetchSqueezeRadarFeed({ minShortPct: 2, limit: 5 }).catch(() => null),
    fetchCapitalRaisingsFeed({ days: 14, limit: 5 }).catch(() => null),
  ]);
  const squeezeTop = squeezeFeed?.ok ? squeezeFeed.items.slice(0, 5) : [];
  const raisingsTop = raisingsFeed?.ok ? raisingsFeed.items.slice(0, 5) : [];

  const battlegrounds = (
    battlegroundsResp ? toBattlegroundRows(battlegroundsResp.stocks) : []
  ).map((row) => ({
    code: row.stockCode,
    name: row.companyName || row.stockCode,
    shortPct: row.shortPct,
    shortPctChange4w: row.shortPctChange4w,
    daysToCover: row.daysToCover,
    squeezeScore: row.squeezeScore,
  }));

  const digest = buildPulseDigest({
    asOfIso: topData?.lastUpdated ?? null,
    gainers: topData?.movers.biggestGainers ?? [],
    losers: topData?.movers.biggestLosers ?? [],
    battlegrounds,
    sectors: industries.map((i) => ({
      name: i.name,
      avgShortPercent: i.avgShortPercent,
      stockCount: i.stockCount,
    })),
  });

  const leadBuild = digest.topBuilders[0];
  const leadCover = digest.topCovering[0];
  const leadSqueeze = digest.topSqueeze[0];
  const leadSector = digest.topSectors[0];

  const maxBuilderShort = Math.max(
    ...digest.topBuilders.map((m) => m.latestShortPosition),
    1,
  );
  const maxCoveringShort = Math.max(
    ...digest.topCovering.map((m) => m.latestShortPosition),
    1,
  );
  const maxSectorAvg = Math.max(
    ...digest.topSectors.map((s) => s.avgShortPercent),
    1,
  );

  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <LLMMeta
        title={`ASX Short-Squeeze & Flow Digest (${digest.asOfDate})`}
        description="Weekly summary of ASX short-interest increases, reductions, crowded squeeze battlegrounds, and sector concentration from official ASIC data."
        keywords={[
          "ASX short squeeze digest",
          "weekly ASX short interest",
          "ASIC short positions summary",
        ]}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={topData?.lastUpdated}
      />

      <div className="space-y-8">
        <Breadcrumbs
          items={[
            { label: "Pulse", href: "/pulse" },
            { label: "Weekly Digest", href: "/pulse/digest" },
          ]}
        />

        {/* Masthead */}
        <header className="border-b border-border pb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-3xl">
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
              Weekly Briefing · ASIC T+4 as of {digest.asOfDate}
            </p>
            <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-foreground sm:text-4xl text-balance">
              ASX Short-Squeeze &amp; Flow Digest
            </h1>
            <p className="mt-2.5 text-sm text-muted-foreground leading-relaxed text-pretty">
              The five largest ASX short-position increases, five largest
              reductions, high days-to-cover squeeze setups, and sector averages
              from official ASIC reports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CopyDigestButton markdown={digest.markdownSummary} />
            <a
              href="/pulse/rss.xml"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 font-mono text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              <Rss className="h-3.5 w-3.5 text-primary" aria-hidden />
              Subscribe RSS
            </a>
            <Link
              href="/calculators?tab=dislocation"
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 font-mono text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              <Compass className="h-3.5 w-3.5 text-primary" aria-hidden />
              Dislocation Matrix
            </Link>
          </div>
        </header>

        {/* Key Readings — unified hairline ledger (Melbourne Terminal) */}
        {(leadBuild ?? leadCover ?? leadSqueeze ?? leadSector) && (
          <section
            aria-label="Weekly digest highlights"
            className="grid grid-cols-2 lg:grid-cols-4 rounded-lg border border-border bg-card divide-y lg:divide-y-0 lg:divide-x divide-border overflow-hidden"
          >
            {leadBuild && (
              <Link
                href={`/shorts/${leadBuild.productCode}`}
                prefetch={false}
                className="group p-4 hover:bg-muted/40 transition-colors"
              >
                <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                  Top Short Build
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xl font-semibold text-foreground group-hover:text-primary">
                    {leadBuild.productCode}
                  </span>
                  <span className="inline-flex items-center gap-0.5 font-mono text-xs font-semibold tabular-nums text-[var(--semantic-red-text)]">
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />+
                    {leadBuild.change.toFixed(2)}pp
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground tabular-nums">
                  {leadBuild.latestShortPosition.toFixed(2)}% short · {leadBuild.name}
                </p>
              </Link>
            )}

            {leadCover && (
              <Link
                href={`/shorts/${leadCover.productCode}`}
                prefetch={false}
                className="group p-4 hover:bg-muted/40 transition-colors"
              >
                <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                  Top Short Cover
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xl font-semibold text-foreground group-hover:text-primary">
                    {leadCover.productCode}
                  </span>
                  <span className="inline-flex items-center gap-0.5 font-mono text-xs font-semibold tabular-nums text-[var(--semantic-green-text)]">
                    <ArrowDownRight className="h-3.5 w-3.5" aria-hidden />
                    {leadCover.change.toFixed(2)}pp
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground tabular-nums">
                  {leadCover.latestShortPosition.toFixed(2)}% short · {leadCover.name}
                </p>
              </Link>
            )}

            {leadSqueeze && (
              <Link
                href={`/shorts/${leadSqueeze.code}/short-interest`}
                prefetch={false}
                className="group p-4 hover:bg-muted/40 transition-colors"
              >
                <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                  Squeeze Leader
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xl font-semibold text-foreground group-hover:text-primary">
                    {leadSqueeze.code}
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                    Score {leadSqueeze.squeezeScore.toFixed(0)}
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground tabular-nums">
                  {leadSqueeze.shortPct.toFixed(2)}% ·{" "}
                  {leadSqueeze.daysToCover > 0
                    ? `${leadSqueeze.daysToCover.toFixed(1)}d DTC`
                    : "DTC —"}
                </p>
              </Link>
            )}

            {leadSector && (
              <div className="p-4">
                <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                  Top Shorted Sector
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="truncate font-serif text-lg font-semibold text-foreground">
                    {leadSector.name}
                  </span>
                  <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-primary">
                    {leadSector.avgShortPercent.toFixed(2)}%
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                  Average across {leadSector.stockCount} ASX stocks
                </p>
              </div>
            )}
          </section>
        )}

        {/* Section 1: Movers Split (Short building vs Short covering) */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Short building */}
          <div>
            <div className="mb-2.5 flex items-baseline justify-between gap-2">
              <h2 className="font-serif text-lg font-semibold text-foreground">
                Short building
              </h2>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                5 largest increases
              </span>
            </div>
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-muted/40 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                <span>Stock</span>
                <span>Short % · Change</span>
              </div>
              <div className="divide-y divide-border">
                {digest.topBuilders.map((m, idx) => (
                  <div
                    key={m.productCode}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span className="mt-0.5 w-4 shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/shorts/${m.productCode}`}
                          prefetch={false}
                          className="font-mono text-xs font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {m.productCode}
                        </Link>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {m.name}
                        </p>
                        <div className="mt-1.5 h-[3px] w-full max-w-[180px] overflow-hidden rounded-sm bg-muted">
                          <div
                            className="h-full rounded-sm bg-[var(--semantic-red)]"
                            style={{
                              width: barPct(m.latestShortPosition, maxBuilderShort),
                            }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                        {m.latestShortPosition.toFixed(2)}%
                      </span>
                      <span className="inline-flex items-center gap-0.5 rounded border border-[var(--semantic-red)]/35 bg-[var(--semantic-red)]/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--semantic-red-text)]">
                        <ArrowUpRight className="h-3 w-3" aria-hidden />+
                        {m.change.toFixed(2)}pp
                      </span>
                      <Link
                        href={`/alerts?stock=${encodeURIComponent(m.productCode)}`}
                        prefetch={false}
                        aria-label={`Set alert for ${m.productCode}`}
                        className="rounded border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                      >
                        <Bell className="h-3 w-3" aria-hidden />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Short covering */}
          <div>
            <div className="mb-2.5 flex items-baseline justify-between gap-2">
              <h2 className="font-serif text-lg font-semibold text-foreground">
                Short covering
              </h2>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                5 largest reductions
              </span>
            </div>
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-muted/40 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                <span>Stock</span>
                <span>Short % · Change</span>
              </div>
              <div className="divide-y divide-border">
                {digest.topCovering.map((m, idx) => (
                  <div
                    key={m.productCode}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span className="mt-0.5 w-4 shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/shorts/${m.productCode}`}
                          prefetch={false}
                          className="font-mono text-xs font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {m.productCode}
                        </Link>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {m.name}
                        </p>
                        <div className="mt-1.5 h-[3px] w-full max-w-[180px] overflow-hidden rounded-sm bg-muted">
                          <div
                            className="h-full rounded-sm bg-[var(--semantic-green)]"
                            style={{
                              width: barPct(m.latestShortPosition, maxCoveringShort),
                            }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                        {m.latestShortPosition.toFixed(2)}%
                      </span>
                      <span className="inline-flex items-center gap-0.5 rounded border border-[var(--semantic-green)]/35 bg-[var(--semantic-green)]/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--semantic-green-text)]">
                        <ArrowDownRight className="h-3 w-3" aria-hidden />
                        {m.change.toFixed(2)}pp
                      </span>
                      <Link
                        href={`/alerts?stock=${encodeURIComponent(m.productCode)}`}
                        prefetch={false}
                        aria-label={`Set alert for ${m.productCode}`}
                        className="rounded border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                      >
                        <Bell className="h-3 w-3" aria-hidden />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Full-width Crowded Squeeze Watch Table (varied rhythm) */}
        <section>
          <div className="mb-2.5 flex items-baseline justify-between gap-2">
            <h2 className="font-serif text-lg font-semibold text-foreground">
              Crowded squeeze watch
            </h2>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              High short interest · tight liquidity
            </span>
          </div>
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-4 border-b border-border bg-muted/40 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <span>Stock</span>
              <span className="text-right">Short % / 4w</span>
              <span className="text-right">DTC</span>
              <span className="text-right">Score</span>
            </div>
            <div className="divide-y divide-border">
              {digest.topSqueeze.map((b) => {
                const ticks = squeezeTicks(b.squeezeScore);
                const rising4w = b.shortPctChange4w > 0.05;
                const falling4w = b.shortPctChange4w < -0.05;
                return (
                  <div
                    key={b.code}
                    className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-4 px-4 py-3 hover:bg-muted/30 transition-colors"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/shorts/${b.code}/short-interest`}
                        prefetch={false}
                        className="font-mono text-xs font-semibold text-foreground hover:text-primary hover:underline"
                      >
                        {b.code}
                      </Link>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {b.name}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-xs font-semibold text-foreground">
                        {b.shortPct.toFixed(2)}%
                      </div>
                      <div
                        className={cn(
                          "text-[10px]",
                          rising4w
                            ? "text-[var(--semantic-red-text)]"
                            : falling4w
                              ? "text-[var(--semantic-green-text)]"
                              : "text-muted-foreground",
                        )}
                      >
                        {rising4w
                          ? `▲ +${b.shortPctChange4w.toFixed(1)}pp`
                          : falling4w
                            ? `▼ ${b.shortPctChange4w.toFixed(1)}pp`
                            : "0.0pp"}
                      </div>
                    </div>
                    <div
                      className={cn(
                        "text-right font-mono text-xs font-semibold tabular-nums",
                        b.daysToCover >= 10 ? "text-primary" : "text-foreground",
                      )}
                    >
                      {b.daysToCover > 0 ? `${b.daysToCover.toFixed(1)}d` : "—"}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-primary">
                        {b.squeezeScore.toFixed(0)}
                      </span>
                      <div className="flex items-center gap-0.5" aria-hidden>
                        {[0, 1, 2, 3, 4].map((seg) => (
                          <span
                            key={seg}
                            className={cn(
                              "h-1 w-2 rounded-sm",
                              seg < ticks ? "bg-primary" : "bg-muted",
                            )}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 3: Sector Short Concentration (single amber ramp) */}
        <section>
          <div className="mb-2.5 flex items-baseline justify-between gap-2">
            <h2 className="font-serif text-lg font-semibold text-foreground">
              Sector short concentration
            </h2>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              ASX sector averages
            </span>
          </div>
          <div className="overflow-hidden rounded-lg border border-border bg-card divide-y divide-border">
            {digest.topSectors.map((sec) => (
              <div key={sec.name} className="px-4 py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="font-mono text-xs font-semibold text-foreground truncate">
                      {sec.name}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                      · {sec.stockCount} stocks
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-foreground">
                    {sec.avgShortPercent.toFixed(2)}%{" "}
                    <span className="font-normal text-muted-foreground">avg</span>
                  </span>
                </div>
                <div className="h-[4px] w-full overflow-hidden rounded-sm bg-muted">
                  <div
                    className="h-full rounded-sm bg-[var(--line-stroke)]"
                    style={{
                      width: barPct(sec.avgShortPercent, maxSectorAvg),
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {(squeezeTop.length > 0 || raisingsTop.length > 0) && (
          <section className="grid gap-4 md:grid-cols-2">
            {squeezeTop.length > 0 && (
              <div className="rounded-lg border border-border bg-card p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-serif text-base font-semibold text-foreground">
                    Days-to-Cover Squeeze Watch
                  </h2>
                  <Link
                    href="/squeeze-radar"
                    prefetch={false}
                    className="font-mono text-[11px] text-primary hover:underline"
                  >
                    Full radar →
                  </Link>
                </div>
                <ul className="divide-y divide-border/60 text-xs">
                  {squeezeTop.map((row) => (
                    <li key={row.stockCode} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <Link
                          href={`/shorts/${row.stockCode}`}
                          prefetch={false}
                          className="font-mono font-semibold text-primary hover:underline"
                        >
                          {row.stockCode}
                        </Link>
                        <span className="ml-2 text-muted-foreground truncate">
                          {row.companyName}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono tabular-nums text-foreground">
                        {row.daysToCover !== null ? `${row.daysToCover.toFixed(1)}d DTC` : "—"} ·{" "}
                        {row.shortPercent.toFixed(1)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {raisingsTop.length > 0 && (
              <div className="rounded-lg border border-border bg-card p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-serif text-base font-semibold text-foreground">
                    Recent ASX Capital Raisings
                  </h2>
                  <Link
                    href="/capital-raisings"
                    prefetch={false}
                    className="font-mono text-[11px] text-primary hover:underline"
                  >
                    All raisings →
                  </Link>
                </div>
                <ul className="divide-y divide-border/60 text-xs">
                  {raisingsTop.map((row, idx) => {
                    const href = safeExternalHref(row.sourceUrl);
                    return (
                      <li key={`${row.stockCode}-${row.announcementDate}-${idx}`} className="py-2 first:pt-0 last:pb-0 space-y-0.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <Link
                            href={`/shorts/${row.stockCode}`}
                            prefetch={false}
                            className="font-mono font-semibold text-primary hover:underline"
                          >
                            {row.stockCode}
                          </Link>
                          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                            {row.announcementDate}
                            {row.shortPercent !== null ? ` · ${row.shortPercent.toFixed(1)}% short` : ""}
                          </span>
                        </div>
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block text-[11px] text-muted-foreground hover:text-foreground hover:underline line-clamp-1"
                          >
                            {row.headline} ↗
                          </a>
                        ) : (
                          <p className="text-[11px] text-muted-foreground line-clamp-1">
                            {row.headline}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        )}

        <DigestSubscribeStrip context="digest" />

        {/* Source, vintage, licence colophon */}
        <footer className="border-t border-border pt-4 font-mono text-[11px] text-muted-foreground leading-relaxed">
          Source: ASIC daily aggregate short-position reports (T+4 reporting
          delay), as of {digest.asOfDate}. General market information only — not
          financial advice.{" "}
          <Link href="/methodology" className="underline hover:text-foreground">
            Methodology
          </Link>{" "}
          ·{" "}
          <Link
            href="/disclaimer#report-corrections"
            className="underline hover:text-foreground"
          >
            Corrections Policy
          </Link>
          .
        </footer>
      </div>
    </DashboardLayout>
  );
}
