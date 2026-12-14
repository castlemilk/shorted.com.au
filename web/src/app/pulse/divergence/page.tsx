import { type Metadata } from "next";
import Link from "next/link";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { eyebrow, lede, pageTitle } from "~/@/lib/typography";
import { cn } from "~/@/lib/utils";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { loadNoticeFeed } from "~/app/actions/ownershipExplorer";
import { getDirectorTrades } from "~/app/actions/getDirectorTrades";
import { bailOnEmptyRender } from "~/app/actions/config";
import {
  buildDivergenceSignals,
  type DirectorSummaryInput,
  type ShortSnapshotInput,
} from "~/@/lib/signals/divergence";
import { DivergenceExplorer } from "./divergence-explorer";

const TITLE = "Short vs. Insider & Substantial-Holder Divergence";
const DESCRIPTION =
  "Live ASX signal feed cross-referencing ASIC daily short positions with substantial-holder notices (Forms 603–605) and Appendix 3Y director trades.";
const PAGE_URL = `${siteConfig.url}/pulse/divergence`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "ASX short interest divergence",
    "ASX substantial holder buying shorted stocks",
    "ASX director buying heavily shorted stocks",
    "short squeeze institutional accumulation ASX",
    "ASIC short positions vs substantial holders",
  ],
  openGraph: {
    title: `${TITLE} | ${siteConfig.name}`,
    description: DESCRIPTION,
    url: PAGE_URL,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: `${TITLE} | ${siteConfig.name}`,
    description: DESCRIPTION,
  },
  alternates: {
    canonical: PAGE_URL,
    languages: {
      "en-AU": PAGE_URL,
      "x-default": PAGE_URL,
    },
  },
};

export const revalidate = 600;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Market Pulse", url: `${siteConfig.url}/pulse` },
  { name: "Divergence Signals", url: PAGE_URL },
];

function summarizeDirectorTrades(
  code: string,
  trades: Array<{
    tradeType?: string;
    totalValue?: number;
    tradeDate?: string;
  }>,
  cutoffIso: string,
): DirectorSummaryInput {
  let buyCount90d = 0;
  let sellCount90d = 0;
  let netBuyValueAud90d = 0;
  let latestDate: string | null = null;

  for (const t of trades) {
    const date = t.tradeDate ?? "";
    if (!date || date < cutoffIso) continue;
    if (!latestDate || date > latestDate) latestDate = date;
    const kind = (t.tradeType ?? "").toLowerCase();
    const val = typeof t.totalValue === "number" && Number.isFinite(t.totalValue) ? t.totalValue : 0;
    if (kind === "buy") {
      buyCount90d++;
      netBuyValueAud90d += val;
    } else if (kind === "sell") {
      sellCount90d++;
      netBuyValueAud90d -= val;
    }
  }

  return {
    code,
    buyCount90d,
    sellCount90d,
    netBuyValueAud90d,
    latestDate,
  };
}

export default async function DivergenceSignalsPage() {
  const [topData, battlegroundsResp, noticesPage] = await Promise.all([
    getTopPageData("3m", 100).catch(() => null),
    getBattlegrounds(BattlegroundView.SQUEEZE, 50, 0).catch(() => null),
    loadNoticeFeed({ windowDays: 90, limit: 100 }).catch(() => null),
  ]);

  if (!topData && !battlegroundsResp && (!noticesPage || !noticesPage.ok)) {
    await bailOnEmptyRender();
  }

  // Merge battlegrounds (richer 4w change + daysToCover) with top-100 short list
  const shortSnapshots: ShortSnapshotInput[] = [];
  const seen = new Set<string>();

  if (battlegroundsResp) {
    for (const row of toBattlegroundRows(battlegroundsResp.stocks)) {
      const code = row.stockCode.toUpperCase();
      if (!code || seen.has(code)) continue;
      seen.add(code);
      shortSnapshots.push({
        code,
        name: row.companyName || code,
        shortPct: row.shortPct,
        shortChangePp: Number.isFinite(row.shortPctChange4w)
          ? row.shortPctChange4w
          : null,
        daysToCover: Number.isFinite(row.daysToCover) ? row.daysToCover : null,
      });
    }
  }

  // Build quick change lookup from topData movers
  const moverDeltaByCode = new Map<string, number>();
  for (const m of [
    ...(topData?.movers.biggestGainers ?? []),
    ...(topData?.movers.biggestLosers ?? []),
  ]) {
    moverDeltaByCode.set(m.productCode.toUpperCase(), m.change);
  }

  for (const item of topData?.stockListItems ?? []) {
    const code = item.productCode.toUpperCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    shortSnapshots.push({
      code,
      name: item.name || code,
      shortPct: item.shortPercentage,
      shortChangePp: moverDeltaByCode.get(code) ?? null,
      daysToCover: null,
    });
  }

  const notices = noticesPage?.ok ? noticesPage.rows : [];

  const noticesAsOf =
    noticesPage?.asOf && noticesPage.asOf.length > 0 ? noticesPage.asOf : null;

  // First pass to identify the top 10 matched tickers for Appendix 3Y enrichment
  const preliminary = buildDivergenceSignals({
    shorts: shortSnapshots,
    notices,
    shortAsOf: topData?.lastUpdated?.slice(0, 10) ?? null,
    noticesAsOf,
  });

  const cutoffDate = new Date(Date.now() - 90 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const topMatchedCodes = preliminary.rows.slice(0, 10).map((r) => r.code);
  const directorResults = await Promise.all(
    topMatchedCodes.map(async (code) => {
      const resp = await getDirectorTrades(code, 25).catch(() => undefined);
      if (!resp) return null;
      return summarizeDirectorTrades(code, resp.trades, cutoffDate);
    }),
  );
  const directorsByCode = new Map<string, DirectorSummaryInput>();
  for (const d of directorResults) {
    if (d) directorsByCode.set(d.code, d);
  }

  const summary = buildDivergenceSignals({
    shorts: shortSnapshots,
    notices,
    directorsByCode,
    shortAsOf: topData?.lastUpdated?.slice(0, 10) ?? null,
    noticesAsOf,
  });

  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <DatasetStructuredData
        datasetInfo={{
          name: TITLE,
          description: DESCRIPTION,
          dateModified: summary.shortAsOf ?? undefined,
          keywords: [
            "ASX short interest divergence",
            "substantial holder notices",
            "Appendix 3Y director trades",
          ],
        }}
      />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={PAGE_URL}
        keywords={[
          "ASX short divergence",
          "substantial holder notices",
          "Appendix 3Y director trades",
          "ASIC short positions",
        ]}
        dataSource="ASIC & ASX"
        dataFrequency="daily"
        lastUpdated={summary.shortAsOf ?? undefined}
      />

      <div className="space-y-6">
        <Breadcrumbs
          items={[
            { label: "Market Pulse", href: "/pulse" },
            { label: "Divergence Signals", href: "/pulse/divergence" },
          ]}
        />

        <header className="space-y-2 border-b border-border/60 pb-5">
          <p className={eyebrow}>Short Interest × Register Intelligence</p>
          <h1 className={cn(pageTitle, "leading-[1.1]")}>{TITLE}</h1>
          <p className={cn(lede, "max-w-3xl")}>
            Cross-referencing elevated ASIC short positions against ASX
            substantial-holder filings and Appendix 3Y director trades to
            highlight where institutional capital disagrees with short sellers.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-xs text-muted-foreground">
            <Link href="/pulse" className="text-primary hover:underline">
              ← Market Pulse
            </Link>
            <Link href="/ownership/notices" className="hover:text-foreground hover:underline">
              All substantial notices
            </Link>
            <Link href="/strategies/short-backtest" className="hover:text-foreground hover:underline">
              Short-interest backtester
            </Link>
          </div>
        </header>

        <DivergenceExplorer summary={summary} />

        <DigestSubscribeStrip context="divergence" />
      </div>
    </DashboardLayout>
  );
}
