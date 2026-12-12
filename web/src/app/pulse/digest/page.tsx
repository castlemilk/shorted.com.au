import { type Metadata } from "next";
import Link from "next/link";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Clock,
  Compass,
  Flame,
  Layers,
  Rss,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { Card, CardContent, CardHeader, CardTitle } from "~/@/components/ui/card";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { getIndustryData } from "~/app/actions/industry/getIndustryData";
import { buildPulseDigest } from "~/@/lib/pulse/digest";
import { eyebrow, pageTitle } from "~/@/lib/typography";
import { cn } from "~/@/lib/utils";
import { CopyDigestButton } from "./copy-digest-button";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";

export const metadata: Metadata = {
  title: "Weekly ASX Short-Squeeze & Flow Digest — ASIC T+4 Summary",
  description:
    "Condensed weekly briefing of the biggest ASX short-interest builders, short covering rallies, crowded squeeze battlegrounds, and sector concentration from official ASIC data.",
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
};

export const revalidate = 300;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Market Pulse", url: `${siteConfig.url}/pulse` },
  { name: "Weekly Digest", url: `${siteConfig.url}/pulse/digest` },
];

function squeezeTier(score: number) {
  if (score >= 80) {
    return {
      label: "Extreme",
      pill: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/35",
      bar: "bg-red-500",
      segments: 5,
    };
  }
  if (score >= 65) {
    return {
      label: "High",
      pill: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/35",
      bar: "bg-orange-500",
      segments: 4,
    };
  }
  return {
    label: "Watch",
    pill: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35",
    bar: "bg-amber-500",
    segments: 3,
  };
}

function barPct(value: number, max: number): string {
  if (!Number.isFinite(value) || max <= 0) return "8%";
  const pct = Math.max(8, Math.min(100, Math.round((value / max) * 100)));
  return `${pct}%`;
}

export default async function PulseDigestPage() {
  const [topData, battlegroundsResp, industries] = await Promise.all([
    getTopPageData("3m", 100).catch(() => null),
    getBattlegrounds(BattlegroundView.SQUEEZE, 10, 0).catch(() => null),
    getIndustryData().catch(() => []),
  ]);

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
        description="Condensed weekly briefing of ASX short-interest builders, short covering, crowded squeeze battlegrounds, and sector concentration from official ASIC data."
        keywords={[
          "ASX short squeeze digest",
          "weekly ASX short interest",
          "ASIC short positions summary",
        ]}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={topData?.lastUpdated}
      />

      <div className="space-y-6">
        <Breadcrumbs
          items={[
            { label: "Pulse", href: "/pulse" },
            { label: "Weekly Digest", href: "/pulse/digest" },
          ]}
        />

        {/* Hero Header */}
        <section className="border-b border-border/40 pb-6 flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="mb-2.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                <Activity className="h-3 w-3" aria-hidden />
                ASIC T+4 · {digest.asOfDate}
              </span>
              <span className={cn(eyebrow, "font-medium")}>
                Weekly Market Briefing
              </span>
            </div>
            <h1 className={cn(pageTitle, "text-balance")}>
              ASX Short-Squeeze &amp; Flow Digest
            </h1>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed text-pretty">
              A concise, shareable summary of where institutional short positions
              are building, where shorts are covering, and which crowded ASX
              stocks carry the highest squeeze tension.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CopyDigestButton markdown={digest.markdownSummary} />
            <a
              href="/pulse/rss.xml"
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              <Rss className="h-3.5 w-3.5 text-orange-500" aria-hidden />
              Subscribe RSS
            </a>
            <Link
              href="/calculators?tab=dislocation"
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              <Compass className="h-3.5 w-3.5 text-primary" aria-hidden />
              Dislocation Matrix
            </Link>
          </div>
        </section>

        {/* Executive KPI Summary Strip */}
        {(leadBuild ?? leadCover ?? leadSqueeze ?? leadSector) && (
          <section
            aria-label="Weekly digest highlights"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            {leadBuild && (
              <Link
                href={`/shorts/${leadBuild.productCode}`}
                prefetch={false}
                className="group rounded-xl border border-rose-500/25 border-t-2 border-t-rose-500 bg-rose-500/[0.04] dark:bg-rose-500/[0.06] p-3.5 transition-colors hover:bg-rose-500/[0.08]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                    Top Short Build
                  </span>
                  <span className="rounded-md bg-rose-500/15 p-1 text-rose-600 dark:text-rose-400">
                    <TrendingUp className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-lg font-extrabold tracking-tight text-foreground group-hover:text-primary">
                    {leadBuild.productCode}
                  </span>
                  <span className="inline-flex items-center gap-0.5 rounded-full border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-rose-700 dark:text-rose-300">
                    +{leadBuild.change.toFixed(2)}pp
                  </span>
                </div>
                <p className="mt-1 truncate text-[11px] text-muted-foreground">
                  {leadBuild.latestShortPosition.toFixed(2)}% short · {leadBuild.name}
                </p>
              </Link>
            )}

            {leadCover && (
              <Link
                href={`/shorts/${leadCover.productCode}`}
                prefetch={false}
                className="group rounded-xl border border-emerald-500/25 border-t-2 border-t-emerald-500 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.06] p-3.5 transition-colors hover:bg-emerald-500/[0.08]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Biggest Cover
                  </span>
                  <span className="rounded-md bg-emerald-500/15 p-1 text-emerald-600 dark:text-emerald-400">
                    <TrendingDown className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-lg font-extrabold tracking-tight text-foreground group-hover:text-primary">
                    {leadCover.productCode}
                  </span>
                  <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {leadCover.change.toFixed(2)}pp
                  </span>
                </div>
                <p className="mt-1 truncate text-[11px] text-muted-foreground">
                  {leadCover.latestShortPosition.toFixed(2)}% short · {leadCover.name}
                </p>
              </Link>
            )}

            {leadSqueeze && (
              <Link
                href={`/shorts/${leadSqueeze.code}/short-interest`}
                prefetch={false}
                className="group rounded-xl border border-orange-500/25 border-t-2 border-t-orange-500 bg-orange-500/[0.04] dark:bg-orange-500/[0.06] p-3.5 transition-colors hover:bg-orange-500/[0.08]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-orange-700 dark:text-orange-400">
                    Squeeze Leader
                  </span>
                  <span className="rounded-md bg-orange-500/15 p-1 text-orange-600 dark:text-orange-400">
                    <Flame className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-lg font-extrabold tracking-tight text-foreground group-hover:text-primary">
                    {leadSqueeze.code}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums",
                      squeezeTier(leadSqueeze.squeezeScore).pill,
                    )}
                  >
                    Score {leadSqueeze.squeezeScore.toFixed(0)}
                  </span>
                </div>
                <p className="mt-1 truncate text-[11px] text-muted-foreground font-mono tabular-nums">
                  {leadSqueeze.shortPct.toFixed(2)}% short ·{" "}
                  {leadSqueeze.daysToCover > 0
                    ? `${leadSqueeze.daysToCover.toFixed(1)}d DTC`
                    : "DTC —"}
                </p>
              </Link>
            )}

            {leadSector && (
              <div className="rounded-xl border border-sky-500/25 border-t-2 border-t-sky-500 bg-sky-500/[0.04] dark:bg-sky-500/[0.06] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                    Top Shorted Sector
                  </span>
                  <span className="rounded-md bg-sky-500/15 p-1 text-sky-600 dark:text-sky-400">
                    <Layers className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="truncate text-base font-bold tracking-tight text-foreground">
                    {leadSector.name}
                  </span>
                  <span className="shrink-0 font-mono text-sm font-extrabold tabular-nums text-sky-700 dark:text-sky-300">
                    {leadSector.avgShortPercent.toFixed(2)}%
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground font-mono tabular-nums">
                  Avg across {leadSector.stockCount} ASX stocks
                </p>
              </div>
            )}
          </section>
        )}

        {/* 2x2 Signal Grid */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Top Short Building */}
          <Card className="overflow-hidden border-t-2 border-t-rose-500">
            <CardHeader className="pb-3 bg-rose-500/[0.04] dark:bg-rose-500/[0.06] border-b border-border/50">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400">
                    <TrendingUp className="h-4 w-4" aria-hidden />
                  </span>
                  <span>Top Short Building</span>
                </CardTitle>
                <span className="rounded-full border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                  Shorts rising · bearish flow
                </span>
              </div>
            </CardHeader>
            <CardContent className="divide-y divide-border/60 text-xs pt-1">
              {digest.topBuilders.map((m, idx) => (
                <div
                  key={m.productCode}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-rose-500/15 font-mono text-[10px] font-bold text-rose-700 dark:text-rose-300">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/shorts/${m.productCode}`}
                        prefetch={false}
                        className="font-mono text-xs font-bold text-foreground hover:text-primary hover:underline"
                      >
                        {m.productCode}
                      </Link>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {m.name}
                      </p>
                      <div className="mt-1.5 h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-rose-500 to-rose-400"
                          style={{
                            width: barPct(m.latestShortPosition, maxBuilderShort),
                          }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-xs font-bold tabular-nums text-foreground">
                      {m.latestShortPosition.toFixed(2)}%
                    </span>
                    <span className="inline-flex items-center gap-0.5 rounded-full border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-rose-700 dark:text-rose-300">
                      <ArrowUpRight className="h-3 w-3" aria-hidden />+
                      {m.change.toFixed(2)}pp
                    </span>
                    <Link
                      href={`/alerts?code=${encodeURIComponent(m.productCode)}`}
                      prefetch={false}
                      aria-label={`Set alert for ${m.productCode}`}
                      className="rounded-md border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                    >
                      <Bell className="h-3 w-3" aria-hidden />
                    </Link>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Top Short Covering */}
          <Card className="overflow-hidden border-t-2 border-t-emerald-500">
            <CardHeader className="pb-3 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.06] border-b border-border/50">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <TrendingDown className="h-4 w-4" aria-hidden />
                  </span>
                  <span>Top Short Covering</span>
                </CardTitle>
                <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Shorts unwinding · relief flow
                </span>
              </div>
            </CardHeader>
            <CardContent className="divide-y divide-border/60 text-xs pt-1">
              {digest.topCovering.map((m, idx) => (
                <div
                  key={m.productCode}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-emerald-500/15 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/shorts/${m.productCode}`}
                        prefetch={false}
                        className="font-mono text-xs font-bold text-foreground hover:text-primary hover:underline"
                      >
                        {m.productCode}
                      </Link>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {m.name}
                      </p>
                      <div className="mt-1.5 h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400"
                          style={{
                            width: barPct(m.latestShortPosition, maxCoveringShort),
                          }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-xs font-bold tabular-nums text-foreground">
                      {m.latestShortPosition.toFixed(2)}%
                    </span>
                    <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                      <ArrowDownRight className="h-3 w-3" aria-hidden />
                      {m.change.toFixed(2)}pp
                    </span>
                    <Link
                      href={`/alerts?code=${encodeURIComponent(m.productCode)}`}
                      prefetch={false}
                      aria-label={`Set alert for ${m.productCode}`}
                      className="rounded-md border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                    >
                      <Bell className="h-3 w-3" aria-hidden />
                    </Link>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Crowded Squeeze Battlegrounds */}
          <Card className="overflow-hidden border-t-2 border-t-orange-500">
            <CardHeader className="pb-3 bg-orange-500/[0.04] dark:bg-orange-500/[0.06] border-b border-border/50">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-orange-500/15 text-orange-600 dark:text-orange-400">
                    <Flame className="h-4 w-4" aria-hidden />
                  </span>
                  <span>Highest Squeeze-Score Battlegrounds</span>
                </CardTitle>
                <span className="rounded-full border border-orange-500/25 bg-orange-500/10 px-2 py-0.5 text-[10px] font-semibold text-orange-700 dark:text-orange-300">
                  Short % · DTC · Heat
                </span>
              </div>
            </CardHeader>
            <CardContent className="divide-y divide-border/60 text-xs pt-1">
              {digest.topSqueeze.map((b) => {
                const tier = squeezeTier(b.squeezeScore);
                const rising4w = b.shortPctChange4w > 0.05;
                const falling4w = b.shortPctChange4w < -0.05;
                return (
                  <div
                    key={b.code}
                    className="py-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/shorts/${b.code}/short-interest`}
                          prefetch={false}
                          className="font-mono text-xs font-bold text-foreground hover:text-primary hover:underline"
                        >
                          {b.code}
                        </Link>
                        {rising4w ? (
                          <span className="inline-flex items-center font-mono text-[10px] font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                            <ArrowUpRight className="h-3 w-3" aria-hidden />+
                            {b.shortPctChange4w.toFixed(1)}pp 4w
                          </span>
                        ) : falling4w ? (
                          <span className="inline-flex items-center font-mono text-[10px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                            <ArrowDownRight className="h-3 w-3" aria-hidden />
                            {b.shortPctChange4w.toFixed(1)}pp 4w
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {b.name}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                      <div className="text-right">
                        <div className="font-bold text-foreground">
                          {b.shortPct.toFixed(2)}%
                        </div>
                        <div
                          className={cn(
                            "inline-flex items-center gap-0.5 text-[10px]",
                            b.daysToCover >= 7
                              ? "text-amber-600 dark:text-amber-400 font-semibold"
                              : "text-muted-foreground",
                          )}
                        >
                          <Clock className="h-2.5 w-2.5" aria-hidden />
                          {b.daysToCover > 0 ? `${b.daysToCover.toFixed(1)}d` : "—"}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-bold",
                            tier.pill,
                          )}
                        >
                          {b.squeezeScore.toFixed(0)} · {tier.label}
                        </span>
                        <div
                          className="flex items-center gap-0.5"
                          aria-hidden
                        >
                          {[0, 1, 2, 3, 4].map((seg) => (
                            <span
                              key={seg}
                              className={cn(
                                "h-1 w-2.5 rounded-full",
                                seg < tier.segments ? tier.bar : "bg-muted",
                              )}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Most Shorted Sectors */}
          <Card className="overflow-hidden border-t-2 border-t-sky-500">
            <CardHeader className="pb-3 bg-sky-500/[0.04] dark:bg-sky-500/[0.06] border-b border-border/50">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400">
                    <Layers className="h-4 w-4" aria-hidden />
                  </span>
                  <span>Most Shorted ASX Sectors</span>
                </CardTitle>
                <span className="rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                  Sector concentration
                </span>
              </div>
            </CardHeader>
            <CardContent className="divide-y divide-border/60 text-xs pt-1">
              {digest.topSectors.map((sec) => {
                const highConcentration = sec.avgShortPercent >= 4;
                return (
                  <div
                    key={sec.name}
                    className="py-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-foreground truncate">
                          {sec.name}
                        </span>
                        <span className="shrink-0 rounded-full border bg-muted/60 px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                          {sec.stockCount} stocks
                        </span>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 font-mono text-xs font-bold tabular-nums",
                          highConcentration
                            ? "text-orange-600 dark:text-orange-400"
                            : "text-foreground",
                        )}
                      >
                        {sec.avgShortPercent.toFixed(2)}%{" "}
                        <span className="font-normal text-muted-foreground">avg</span>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          "h-full rounded-full",
                          highConcentration
                            ? "bg-gradient-to-r from-orange-500 to-amber-400"
                            : "bg-gradient-to-r from-sky-500 to-cyan-400",
                        )}
                        style={{
                          width: barPct(sec.avgShortPercent, maxSectorAvg),
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>

        <DigestSubscribeStrip context="digest" />

        <p className="text-xs text-muted-foreground">
          Built from official ASIC daily aggregate short-position reports (T+4
          reporting delay). General market information only — not financial
          advice. See{" "}
          <Link href="/methodology" className="underline hover:text-foreground">
            Methodology
          </Link>{" "}
          and{" "}
          <Link
            href="/disclaimer#report-corrections"
            className="underline hover:text-foreground"
          >
            Corrections Policy
          </Link>
          .
        </p>
      </div>
    </DashboardLayout>
  );
}
