import { ArrowUpRight } from "lucide-react";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { buildPulseDigest } from "~/@/lib/pulse/digest";

export const revalidate = 1800;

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
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div>
          <h1 className="font-serif text-base font-semibold tracking-tight text-foreground">
            ASX Short Flow Pulse
          </h1>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            ASIC T+4{topData?.lastUpdated && ` · ${digest.asOfDate}`}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <a
            href="https://shorted.com.au/alerts?utm_source=embed_pulse&utm_medium=embed&utm_campaign=short_flow_widget"
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline"
          >
            Set Alerts
          </a>
          <a
            href="https://shorted.com.au/pulse/digest?utm_source=embed_pulse&utm_medium=embed&utm_campaign=short_flow_widget"
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-[11px] font-semibold text-primary hover:underline"
          >
            Full Digest →
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Short Building
          </div>
          <div className="divide-y divide-border rounded-md border border-border bg-card overflow-hidden">
            {digest.topBuilders.slice(0, 5).map((m, idx) => (
              <div
                key={m.productCode}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono text-[10px] text-muted-foreground w-3 tabular-nums">
                    {idx + 1}
                  </span>
                  <a
                    href={`https://shorted.com.au/shorts/${encodeURIComponent(m.productCode)}?utm_source=embed_pulse&utm_medium=embed&utm_campaign=short_flow_widget`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono font-semibold text-foreground hover:text-primary hover:underline"
                  >
                    {m.productCode}
                  </a>
                </div>
                <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                  <span className="font-semibold">
                    {m.latestShortPosition.toFixed(2)}%
                  </span>
                  <span className="inline-flex items-center rounded border border-[var(--semantic-red)]/35 bg-[var(--semantic-red)]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--semantic-red-text)]">
                    <ArrowUpRight className="h-2.5 w-2.5" aria-hidden />+
                    {m.change.toFixed(2)}pp
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Squeeze Watch
          </div>
          <div className="divide-y divide-border rounded-md border border-border bg-card overflow-hidden">
            {digest.topSqueeze.slice(0, 5).map((b, idx) => (
              <div
                key={b.code}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono text-[10px] text-muted-foreground w-3 tabular-nums">
                    {idx + 1}
                  </span>
                  <a
                    href={`https://shorted.com.au/shorts/${encodeURIComponent(b.code)}/short-interest?utm_source=embed_pulse&utm_medium=embed&utm_campaign=short_flow_widget`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono font-semibold text-foreground hover:text-primary hover:underline"
                  >
                    {b.code}
                  </a>
                </div>
                <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                  <span className="font-semibold">{b.shortPct.toFixed(2)}%</span>
                  <span className="text-[10px] text-muted-foreground">
                    {b.daysToCover > 0 ? `${b.daysToCover.toFixed(1)}d` : "—"}
                  </span>
                  <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-primary">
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
