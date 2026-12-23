import Link from "next/link";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Calculator,
  Flame,
  Layers,
  LayoutTemplate,
  Rss,
  ShieldAlert,
} from "lucide-react";
import { Badge } from "~/@/components/ui/badge";
import { Button } from "~/@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import { cn } from "~/@/lib/utils";
import { eyebrow, pageTitle } from "~/@/lib/typography";
import { type TopPageData } from "~/app/actions/top/getTopPageData";
import { type IndustryStats } from "~/app/actions/industry/getIndustryData";
import { type MarketMoveView } from "~/@/lib/market-moves/view";
import {
  findCorporateActionForCode,
  isDeferredSettlementCode,
} from "~/@/lib/shorts/corporate-actions";
import {
  PulseCommunityStrip,
  type PulseCommunityCandidate,
} from "./pulse-community-strip";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";

export interface PulseBattlegroundItem {
  code: string;
  name: string;
  shortPct: number;
  shortPctChange4w: number;
  daysToCover: number;
}

export interface PulseContentProps {
  topData: TopPageData | null;
  battlegrounds: PulseBattlegroundItem[];
  industries: IndustryStats[];
  marketMoves: MarketMoveView[];
}

function formatAsOf(iso?: string): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Australia/Sydney",
  });
}

export function PulseContent({
  topData,
  battlegrounds,
  industries,
  marketMoves,
}: PulseContentProps) {
  const asOf = formatAsOf(topData?.lastUpdated);
  const asOfIso = topData?.lastUpdated?.slice(0, 10) ?? null;
  const isComparableMover = (code: string) =>
    !isDeferredSettlementCode(code) &&
    findCorporateActionForCode(code, asOfIso) === null;
  const gainers = (topData?.movers.biggestGainers ?? []).filter((m) =>
    isComparableMover(m.productCode),
  );
  const losers = (topData?.movers.biggestLosers ?? []).filter((m) =>
    isComparableMover(m.productCode),
  );
  const volatile = (topData?.movers.mostVolatile ?? []).filter((m) =>
    isComparableMover(m.productCode),
  );
  const communityCandidates: PulseCommunityCandidate[] = [];
  const seenCommunity = new Set<string>();
  for (const row of battlegrounds) {
    if (!seenCommunity.has(row.code)) {
      seenCommunity.add(row.code);
      communityCandidates.push({
        code: row.code,
        name: row.name,
        shortPct: row.shortPct,
      });
    }
  }
  for (const m of [...gainers, ...losers]) {
    if (!seenCommunity.has(m.productCode)) {
      seenCommunity.add(m.productCode);
      communityCandidates.push({
        code: m.productCode,
        name: m.name,
        shortPct: m.latestShortPosition,
      });
    }
  }
  const topIndustries = [...industries]
    .filter((i) => i.stockCount > 0 && i.avgShortPercent > 0)
    .sort((a, b) => b.avgShortPercent - a.avgShortPercent)
    .slice(0, 6);
  const notableMoves = marketMoves.slice(0, 5);

  const hasAnyLiveData =
    gainers.length > 0 ||
    losers.length > 0 ||
    battlegrounds.length > 0 ||
    topIndustries.length > 0 ||
    notableMoves.length > 0;

  return (
    <div className="space-y-8">
      <section className="border-b border-border/40 pb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className={cn(eyebrow, "mb-2 font-medium")}>
              ASX Short Flow Monitor
            </p>
            <h1 className={pageTitle}>Market Pulse</h1>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              Live overview of unusual ASX short-interest moves, crowded
              battleground trades, sector concentration, and observed market
              catalysts — built from official ASIC daily short position reports
              (T+4){asOf ? ` as of ${asOf}` : ""}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/pulse/divergence" prefetch={false}>
                <Activity className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                Divergence feed
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/alerts" prefetch={false}>
                <Bell className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                Set alerts
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/calculators?tab=portfolio" prefetch={false}>
                <ShieldAlert className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                Portfolio risk
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/calculators" prefetch={false}>
                <Calculator className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                Calculators
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/templates" prefetch={false}>
                <LayoutTemplate className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                Templates
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href="/pulse/rss.xml" title="Subscribe to Market Pulse RSS feed">
                <Rss className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                RSS
              </a>
            </Button>
          </div>
        </div>
      </section>

      {!hasAnyLiveData ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Market Pulse data is temporarily unavailable. Check the{" "}
            <Link href="/top" className="text-primary underline underline-offset-4">
              top 100 most shorted ASX stocks
            </Link>{" "}
            or{" "}
            <Link href="/battlegrounds" className="text-primary underline underline-offset-4">
              squeeze battlegrounds
            </Link>{" "}
            directly.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 1. Short Flow Movers */}
          {(gainers.length > 0 || losers.length > 0 || volatile.length > 0) && (
            <section aria-labelledby="pulse-movers-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="pulse-movers-heading"
                  className="text-lg font-semibold tracking-tight"
                >
                  Short Flow Movers (3-Month Window)
                </h2>
                <Link
                  href="/top"
                  prefetch={false}
                  className="text-xs text-primary hover:underline"
                >
                  Full Top 100 rankings →
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ArrowUpRight className="h-4 w-4 text-red-500 uplift:text-loss" aria-hidden />
                      Shorts Building
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Largest percentage-point increases in short interest
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="divide-y">
                    {gainers.map((m) => (
                      <div
                        key={m.productCode}
                        className="flex items-center justify-between gap-2 py-2 text-sm"
                      >
                        <Link
                          href={`/shorts/${m.productCode}`}
                          prefetch={false}
                          className="min-w-0 flex-1 pr-2 hover:text-primary transition-colors"
                        >
                          <span className="font-mono font-semibold">{m.productCode}</span>
                          <span className="ml-2 text-xs text-muted-foreground truncate">
                            {m.name}
                          </span>
                        </Link>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right font-mono tabular-nums text-xs">
                            <div className="font-semibold text-red-600 dark:text-red-400 uplift:text-loss">
                              +{m.change.toFixed(2)} pp
                            </div>
                            <div className="text-muted-foreground">
                              {m.latestShortPosition.toFixed(2)}%
                            </div>
                          </div>
                          <Link
                            href={`/alerts?stock=${encodeURIComponent(m.productCode)}&condition=short-interest-rises&threshold=1`}
                            prefetch={false}
                            aria-label={`Set alert for ${m.productCode}`}
                            title={`Alert on ${m.productCode} short-interest rise`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-primary transition-colors"
                          >
                            <Bell className="h-3.5 w-3.5" aria-hidden />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ArrowDownRight
                        className="h-4 w-4 text-emerald-500 uplift:text-gain"
                        aria-hidden
                      />
                      Shorts Covering
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Largest percentage-point reductions (unwinds)
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="divide-y">
                    {losers.map((m) => (
                      <div
                        key={m.productCode}
                        className="flex items-center justify-between gap-2 py-2 text-sm"
                      >
                        <Link
                          href={`/shorts/${m.productCode}`}
                          prefetch={false}
                          className="min-w-0 flex-1 pr-2 hover:text-primary transition-colors"
                        >
                          <span className="font-mono font-semibold">{m.productCode}</span>
                          <span className="ml-2 text-xs text-muted-foreground truncate">
                            {m.name}
                          </span>
                        </Link>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right font-mono tabular-nums text-xs">
                            <div className="font-semibold text-emerald-600 dark:text-emerald-400 uplift:text-gain">
                              {m.change.toFixed(2)} pp
                            </div>
                            <div className="text-muted-foreground">
                              {m.latestShortPosition.toFixed(2)}%
                            </div>
                          </div>
                          <Link
                            href={`/alerts?stock=${encodeURIComponent(m.productCode)}&condition=short-interest-above&threshold=${Math.max(1, Math.ceil(m.latestShortPosition + 1))}`}
                            prefetch={false}
                            aria-label={`Set alert for ${m.productCode}`}
                            title={`Alert on ${m.productCode} short interest`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-primary transition-colors"
                          >
                            <Bell className="h-3.5 w-3.5" aria-hidden />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Activity className="h-4 w-4 text-amber-500 uplift:text-warn" aria-hidden />
                      Most Volatile Positioning
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Widest short-interest swings over the period
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="divide-y">
                    {volatile.map((m) => (
                      <div
                        key={m.productCode}
                        className="flex items-center justify-between gap-2 py-2 text-sm"
                      >
                        <Link
                          href={`/shorts/${m.productCode}`}
                          prefetch={false}
                          className="min-w-0 flex-1 pr-2 hover:text-primary transition-colors"
                        >
                          <span className="font-mono font-semibold">{m.productCode}</span>
                          <span className="ml-2 text-xs text-muted-foreground truncate">
                            {m.name}
                          </span>
                        </Link>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right font-mono tabular-nums text-xs">
                            <div className="font-semibold">
                              {m.latestShortPosition.toFixed(2)}%
                            </div>
                            <div className="text-muted-foreground">
                              σ {m.volatility.toFixed(2)}
                            </div>
                          </div>
                          <Link
                            href={`/alerts?stock=${encodeURIComponent(m.productCode)}&condition=short-interest-rises&threshold=1`}
                            prefetch={false}
                            aria-label={`Set alert for ${m.productCode}`}
                            title={`Alert on ${m.productCode} short-interest volatility`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-primary transition-colors"
                          >
                            <Bell className="h-3.5 w-3.5" aria-hidden />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>
            </section>
          )}

          {/* 2. Crowded Battlegrounds + Sector Concentration */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {battlegrounds.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Flame className="h-4 w-4 text-orange-500 uplift:text-primary" aria-hidden />
                        Crowded Trades &amp; Squeeze Watch
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Elevated short interest combined with days-to-cover pressure
                      </CardDescription>
                    </div>
                    <Link
                      href="/battlegrounds"
                      prefetch={false}
                      className="text-xs text-primary hover:underline shrink-0"
                    >
                      All battlegrounds →
                    </Link>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-y bg-muted/40 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                          <th className="px-4 py-2 font-medium">Stock</th>
                          <th className="px-3 py-2 text-right font-medium">Short %</th>
                          <th className="px-3 py-2 text-right font-medium">4W Δ</th>
                          <th className="px-4 py-2 text-right font-medium">DTC</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {battlegrounds.map((row) => (
                          <tr key={row.code} className="hover:bg-muted/30">
                            <td className="px-4 py-2">
                              <Link
                                href={`/shorts/${row.code}/short-interest`}
                                prefetch={false}
                                className="font-mono font-semibold text-primary hover:underline"
                              >
                                {row.code}
                              </Link>
                              <span className="ml-2 text-muted-foreground truncate">
                                {row.name}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">
                              {row.shortPct.toFixed(2)}%
                            </td>
                            <td
                              className={cn(
                                "px-3 py-2 text-right font-mono tabular-nums",
                                row.shortPctChange4w > 0
                                  ? "text-red-600 dark:text-red-400 uplift:text-loss"
                                  : row.shortPctChange4w < 0
                                    ? "text-emerald-600 dark:text-emerald-400 uplift:text-gain"
                                    : "text-muted-foreground",
                              )}
                            >
                              {row.shortPctChange4w >= 0 ? "+" : ""}
                              {row.shortPctChange4w.toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-muted-foreground">
                              <div className="inline-flex items-center justify-end gap-2">
                                <span>
                                  {row.daysToCover > 0
                                    ? `${row.daysToCover.toFixed(1)}d`
                                    : "—"}
                                </span>
                                <Link
                                  href={`/alerts?stock=${encodeURIComponent(row.code)}&condition=short-interest-above&threshold=${Math.max(1, Math.ceil(row.shortPct + 1))}`}
                                  prefetch={false}
                                  aria-label={`Set alert for ${row.code}`}
                                  title={`Set short-interest alert for ${row.code}`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-primary transition-colors"
                                >
                                  <Bell className="h-3.5 w-3.5" aria-hidden />
                                </Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}

            {topIndustries.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Layers className="h-4 w-4 text-primary" aria-hidden />
                        Most Shorted ASX Sectors
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Industries ranked by average short interest
                      </CardDescription>
                    </div>
                    <Link
                      href="/themes"
                      prefetch={false}
                      className="text-xs text-primary hover:underline shrink-0"
                    >
                      Curated themes →
                    </Link>
                  </div>
                </CardHeader>
                <CardContent className="divide-y">
                  {topIndustries.map((ind) => (
                    <div
                      key={ind.slug}
                      className="flex items-center justify-between py-2.5 text-xs gap-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/industry/${ind.slug}`}
                          prefetch={false}
                          className="font-medium text-foreground hover:text-primary hover:underline"
                        >
                          {ind.name}
                        </Link>
                        <p className="text-muted-foreground mt-0.5">
                          {ind.stockCount} shorted stocks
                          {ind.topStock
                            ? ` · Top: ${ind.topStock.code} (${ind.topStock.shortPercent.toFixed(1)}%)`
                            : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge variant="secondary" className="font-mono tabular-nums">
                          {ind.avgShortPercent.toFixed(2)}% avg
                        </Badge>
                        <Link
                          href={`/alerts?industry=${encodeURIComponent(ind.slug)}&condition=new-top-ten-entry`}
                          prefetch={false}
                          aria-label={`Set alert for ${ind.name}`}
                          title={`Alert on new top-10 short entries in ${ind.name}`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-primary transition-colors"
                        >
                          <Bell className="h-3.5 w-3.5" aria-hidden />
                        </Link>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>

          {/* 2b. Most Discussed Shorted Stocks (Community Strip) */}
          <PulseCommunityStrip candidates={communityCandidates} />

          {/* 3. Recent Observed Market Moves */}
          {notableMoves.length > 0 && (
            <section aria-labelledby="pulse-moves-feed-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="pulse-moves-feed-heading"
                  className="text-lg font-semibold tracking-tight"
                >
                  Recent Observed ASX Moves
                </h2>
                <Link
                  href="/market-moves"
                  prefetch={false}
                  className="text-xs text-primary hover:underline"
                >
                  Full moves feed →
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {notableMoves.map((move) => (
                  <Card key={move.moveKey}>
                    <CardContent className="p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          {move.stockCode ? (
                            <Link
                              href={`/shorts/${move.stockCode}`}
                              prefetch={false}
                              className="font-mono font-semibold text-primary hover:underline"
                            >
                              {move.stockCode}
                            </Link>
                          ) : (
                            <Badge variant="outline" className="text-[10px] uppercase">
                              {move.kind}
                            </Badge>
                          )}
                          <span className="text-muted-foreground truncate">
                            {move.companyName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {typeof move.changePct === "number" && (
                            <span
                              className={cn(
                                "font-mono font-semibold tabular-nums",
                                move.changePct >= 0
                                  ? "text-emerald-600 dark:text-emerald-400 uplift:text-gain"
                                  : "text-red-600 dark:text-red-400 uplift:text-loss",
                              )}
                            >
                              {move.changePct >= 0 ? "+" : ""}
                              {move.changePct.toFixed(1)}%
                            </span>
                          )}
                          {move.stockCode && (
                            <Link
                              href={`/alerts?stock=${encodeURIComponent(move.stockCode)}&condition=short-interest-rises&threshold=1`}
                              prefetch={false}
                              aria-label={`Set alert for ${move.stockCode}`}
                              title={`Set alert for ${move.stockCode}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-primary transition-colors"
                            >
                              <Bell className="h-3.5 w-3.5" aria-hidden />
                            </Link>
                          )}
                        </div>
                      </div>
                      <h3 className="text-sm font-medium leading-snug">
                        {move.headline}
                      </h3>
                      {move.summary && (
                        <p className="text-xs text-muted-foreground line-clamp-2">
                          {move.summary}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <DigestSubscribeStrip context="pulse" />
    </div>
  );
}
