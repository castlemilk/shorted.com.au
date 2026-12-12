import { type Metadata } from "next";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Bell, Compass, Flame, Rss } from "lucide-react";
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

        <section className="border-b border-border/40 pb-6 flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className={cn(eyebrow, "mb-2 font-medium")}>
              Weekly Briefing · ASIC T+4 as of {digest.asOfDate}
            </p>
            <h1 className={pageTitle}>ASX Short-Squeeze &amp; Flow Digest</h1>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              A concise, shareable summary of where institutional short positions
              are building, where shorts are covering, and which crowded ASX
              stocks carry the highest squeeze tension.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CopyDigestButton markdown={digest.markdownSummary} />
            <a
              href="/pulse/rss.xml"
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
            >
              <Rss className="h-3.5 w-3.5" aria-hidden />
              Subscribe RSS
            </a>
            <Link
              href="/calculators?tab=dislocation"
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
            >
              <Compass className="h-3.5 w-3.5 text-primary" aria-hidden />
              Dislocation Matrix
            </Link>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <ArrowUpRight className="h-4 w-4 text-rose-500" aria-hidden />
                Top Short Building
              </CardTitle>
            </CardHeader>
            <CardContent className="divide-y text-xs">
              {digest.topBuilders.map((m) => (
                <div
                  key={m.productCode}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/shorts/${m.productCode}`}
                      prefetch={false}
                      className="font-mono font-semibold text-foreground hover:text-primary hover:underline"
                    >
                      {m.productCode}
                    </Link>
                    <p className="text-muted-foreground truncate">{m.name}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-semibold tabular-nums">
                      {m.latestShortPosition.toFixed(2)}%
                    </span>
                    <span className="font-mono text-rose-600 dark:text-rose-400 tabular-nums">
                      +{m.change.toFixed(2)}pp
                    </span>
                    <Link
                      href={`/alerts?code=${encodeURIComponent(m.productCode)}`}
                      prefetch={false}
                      aria-label={`Set alert for ${m.productCode}`}
                      className="rounded border p-1 hover:bg-accent"
                    >
                      <Bell className="h-3 w-3" aria-hidden />
                    </Link>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <ArrowDownRight className="h-4 w-4 text-emerald-500" aria-hidden />
                Top Short Covering
              </CardTitle>
            </CardHeader>
            <CardContent className="divide-y text-xs">
              {digest.topCovering.map((m) => (
                <div
                  key={m.productCode}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/shorts/${m.productCode}`}
                      prefetch={false}
                      className="font-mono font-semibold text-foreground hover:text-primary hover:underline"
                    >
                      {m.productCode}
                    </Link>
                    <p className="text-muted-foreground truncate">{m.name}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-semibold tabular-nums">
                      {m.latestShortPosition.toFixed(2)}%
                    </span>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {m.change.toFixed(2)}pp
                    </span>
                    <Link
                      href={`/alerts?code=${encodeURIComponent(m.productCode)}`}
                      prefetch={false}
                      aria-label={`Set alert for ${m.productCode}`}
                      className="rounded border p-1 hover:bg-accent"
                    >
                      <Bell className="h-3 w-3" aria-hidden />
                    </Link>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Flame className="h-4 w-4 text-orange-500" aria-hidden />
                Highest Squeeze-Score Battlegrounds
              </CardTitle>
            </CardHeader>
            <CardContent className="divide-y text-xs">
              {digest.topSqueeze.map((b) => (
                <div
                  key={b.code}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/shorts/${b.code}/short-interest`}
                      prefetch={false}
                      className="font-mono font-semibold text-foreground hover:text-primary hover:underline"
                    >
                      {b.code}
                    </Link>
                    <p className="text-muted-foreground truncate">{b.name}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="font-semibold">{b.shortPct.toFixed(2)}%</span>
                    <span className="text-muted-foreground">
                      {b.daysToCover > 0 ? `${b.daysToCover.toFixed(1)}d DTC` : "—"}
                    </span>
                    <span className="rounded-full bg-orange-500/10 px-2 py-0.5 text-[10px] font-semibold text-orange-700 dark:text-orange-300">
                      Score {b.squeezeScore.toFixed(0)}
                    </span>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Most Shorted ASX Sectors</CardTitle>
            </CardHeader>
            <CardContent className="divide-y text-xs">
              {digest.topSectors.map((sec) => (
                <div
                  key={sec.name}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <span className="font-medium text-foreground">{sec.name}</span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    <strong className="text-foreground">
                      {sec.avgShortPercent.toFixed(2)}%
                    </strong>{" "}
                    avg ({sec.stockCount} stocks)
                  </span>
                </div>
              ))}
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
