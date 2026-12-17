import Link from "next/link";
import { requireAdmin } from "~/server/admin";
import { siteConfig } from "~/@/config/site";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { getIndustryData } from "~/app/actions/industry/getIndustryData";
import { getBroadcasts } from "~/app/actions/getBroadcasts";
import { buildPulseDigest } from "~/@/lib/pulse/digest";
import Container from "@/components/ui/container";
import { DigestPreviewClient } from "./digest-preview-client";
import { PortfolioDigestAdminPanel } from "./portfolio-digest-admin-panel";

export const dynamic = "force-dynamic";

export default async function AdminDigestPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  await requireAdmin();
  const { id: initialBroadcastId } = await searchParams;

  const [topData, battlegroundsResp, industries, broadcasts] =
    await Promise.all([
      getTopPageData("3m", 100).catch(() => null),
      getBattlegrounds(BattlegroundView.SQUEEZE, 10, 0).catch(() => null),
      getIndustryData().catch(() => []),
      getBroadcasts().catch(() => []),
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
    <Container>
      <div className="space-y-6 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground font-medium">
              Admin · Email Preview Workbench
            </p>
            <h1 className="text-3xl font-bold tracking-tight mt-1">
              Weekly Short Digest Preview
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Inspect the live rendered HTML &amp; plain-text Weekly ASX
              Short-Squeeze Digest across desktop and mobile viewports before
              sending.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Link
              href="/pulse/digest"
              className="rounded-md border px-3 py-1.5 font-medium hover:bg-accent"
            >
              Public digest page →
            </Link>
            <Link
              href="/admin/broadcasts"
              className="rounded-md border px-3 py-1.5 font-medium hover:bg-accent"
            >
              Broadcasts queue
            </Link>
            <Link
              href="/admin"
              className="rounded-md border px-3 py-1.5 font-medium hover:bg-accent"
            >
              Admin home
            </Link>
          </div>
        </div>

        <DigestPreviewClient
          digest={digest}
          siteUrl={siteConfig.url}
          recentBroadcasts={broadcasts}
          initialBroadcastId={initialBroadcastId ?? null}
        />

        <PortfolioDigestAdminPanel />
      </div>
    </Container>
  );
}
