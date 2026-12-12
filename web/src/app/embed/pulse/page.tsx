import { ArrowUpRight, Flame, TrendingUp } from "lucide-react";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { buildPulseDigest } from "~/@/lib/pulse/digest";

export const revalidate = 300;

export default async function EmbedPulsePage() {
  const [topData, battlegroundsResp] = await Promise.all([
    getTopPageData("3m", 50).catch(() => null),
    getBattlegrounds(BattlegroundView.SQUEEZE, 5, 0).catch(() => null),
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
    sectors: [],
  });

  return (
    <div className="p-3 bg-background text-foreground space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2 border-b pb-2">
        <div>
          <h1 className="text-sm font-bold tracking-tight flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-primary" aria-hidden />
            ASX Short Flow Pulse
          </h1>
          <p className="text-[11px] font-mono text-muted-foreground">
            ASIC T+4 as of {digest.asOfDate}
          </p>
        </div>
        <a
          href="https://shorted.com.au/pulse/digest"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/20 transition-colors"
        >
          Full Digest →
        </a>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            <TrendingUp className="h-3.5 w-3.5" aria-hidden />
            Top Short Building
          </div>
          <div className="divide-y rounded-lg border border-t-2 border-t-rose-500 overflow-hidden">
            {digest.topBuilders.slice(0, 5).map((m, idx) => (
              <div
                key={m.productCode}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono text-[10px] font-bold text-muted-foreground w-3">
                    {idx + 1}
                  </span>
                  <a
                    href={`https://shorted.com.au/shorts/${encodeURIComponent(m.productCode)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono font-bold text-foreground hover:text-primary hover:underline"
                  >
                    {m.productCode}
                  </a>
                </div>
                <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                  <span className="font-semibold">
                    {m.latestShortPosition.toFixed(2)}%
                  </span>
                  <span className="inline-flex items-center rounded-full border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.25 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                    <ArrowUpRight className="h-2.5 w-2.5" aria-hidden />+
                    {m.change.toFixed(2)}pp
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400">
            <Flame className="h-3.5 w-3.5" aria-hidden />
            Squeeze Watch
          </div>
          <div className="divide-y rounded-lg border border-t-2 border-t-orange-500 overflow-hidden">
            {digest.topSqueeze.slice(0, 5).map((b, idx) => (
              <div
                key={b.code}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono text-[10px] font-bold text-muted-foreground w-3">
                    {idx + 1}
                  </span>
                  <a
                    href={`https://shorted.com.au/shorts/${encodeURIComponent(b.code)}/short-interest`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono font-bold text-foreground hover:text-primary hover:underline"
                  >
                    {b.code}
                  </a>
                </div>
                <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                  <span className="font-semibold">{b.shortPct.toFixed(2)}%</span>
                  <span className="text-[10px] text-muted-foreground">
                    {b.daysToCover > 0 ? `${b.daysToCover.toFixed(1)}d` : "—"}
                  </span>
                  <span className="rounded-full border border-orange-500/35 bg-orange-500/15 px-1.5 py-0.25 text-[10px] font-bold text-orange-700 dark:text-orange-300">
                    {b.squeezeScore.toFixed(0)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
