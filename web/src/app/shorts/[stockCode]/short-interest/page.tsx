import { type Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  StockChartHeading,
} from "~/@/components/charts/stock-chart-section";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { cleanCompanyName } from "~/@/lib/company-name";
import { stockTabMetadata } from "~/@/lib/seo/stock-tab-metadata";
import { stockTabTitle } from "~/@/lib/seo/stock-tab-title";
import { stockTabHref, stockTabLabel } from "~/@/lib/stocks/stock-tabs";
import { ShortInterestHistory } from "../short-interest-history";
// Client islands that import @connectrpc/connect: client-only, each imported
// from its "use client" loader, which holds the next/dynamic with ssr: false (a
// server component may not call it). The chart is StockChartPanelLazy, the loader
// the Overview uses too: it starts the panel's download after the page is in the
// browser, on both chart tabs (stock-chart-panel-lazy.tsx).
import { StockChartPanelLazy } from "~/@/components/charts/stock-chart-panel-lazy";
import { PeerComparisonTable } from "~/@/components/company/peer-comparison-table-loader";
import { StockSignals } from "~/@/components/company/stock-signals-loader";
import { StockVerdict } from "~/@/components/company/stock-verdict-loader";
import { ShortSqueezeSimulatorCard } from "~/@/components/shorts/squeeze-simulator-card-loader";
import { PeakShortReplayCard } from "~/@/components/shorts/peak-short-replay-card-loader";
import { ShortRegimeDistributionCard } from "~/@/components/shorts/regime-distribution-card";
import { computeShortRegimeDistribution } from "~/@/lib/shorts/regime-distribution";
import { getDailyShortSeries } from "~/app/actions/getDailyShortSeries";
import { loadStockOrFail } from "../stock-page-data";
import { STOCK_CODE_PATTERN } from "../stock-page-shared";
import { lastClose } from "~/@/lib/stocks/last-close";

// On-demand ISR: the empty generateStaticParams is what makes the segment
// statically optimisable; without it revalidate is inert (see the overview).
// A day: everything here is ASIC data the sync expires by stock:<CODE> when it
// writes this stock (see layout.tsx).
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}

interface PageProps {
  params: Promise<{ stockCode: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const code = (await params).stockCode.toUpperCase();
  return stockTabMetadata({
    code,
    tab: "short-interest",
    title: (company) => stockTabTitle(code, "Short Interest History & FAQ", company),
    description: (company) =>
      `${company} (ASX:${code}) short interest over time: trend, peak, peer comparison and the questions investors ask. Official ASIC data, T+4.`,
    keywords: [`${code} short interest history`, `${code} short position trend`, `${code} most shorted`, "ASIC short positions"],
    // The tab is one sentence for a stock ASIC reports no short position in,
    // and isStockIndexable would still index a named, enriched one. A predicate,
    // not a flag: the builder calls it only for a stock it could read, so a
    // getStock outage fails open instead of noindexing every stock.
    noindexWhen: (stock) => !(stock.percentageShorted > 0),
  });
}

export default async function ShortInterestPage({ params }: PageProps) {
  const code = (await params).stockCode.toUpperCase();
  if (!STOCK_CODE_PATTERN.test(code)) notFound();
  // 404s an unknown code and FAILS the render on a transient read, so a
  // degraded page is never baked into the ISR cache (see stock-page-data.ts).
  const stock = await loadStockOrFail(code);
  const companyName = cleanCompanyName(stock.name || code, code);
  // ShortInterestHistory renders nothing for a stock ASIC reports no short
  // position in, which would leave an empty card here: say so in a sentence
  // instead (the Overview block this tab replaces was gated the same way).
  const hasShortInterest = stock.percentageShorted > 0;
  // Reuses the React-cached + unstable_cached daily series already read by
  // layout.tsx / ShortInterestHistory (zero extra backend call).
  const dailySeries = hasShortInterest
    ? await getDailyShortSeries(code).catch(() => [])
    : [];
  const regimeDistribution = computeShortRegimeDistribution(dailySeries);

  return (
    <>
      <BreadcrumbStructuredData
        items={[
          { label: "Stocks", href: "/stocks" },
          { label: code, href: stockTabHref(code, "overview") },
          { label: stockTabLabel("short-interest"), href: stockTabHref(code, "short-interest") },
        ]}
      />
      <h1 className="sr-only">{companyName} ({code}) short interest history</h1>
      <div className="flex min-w-0 flex-col gap-4 md:gap-6">
        {/* The chart is this tab's first block, opened on the short series: the
            one the tab is about. A stock with no short history has nothing to
            show there, so it opens on the combined view instead. The view,
            indicators and divergence are kept for this tab apart from the
            Overview's; the period is shared with it (chart-prefs.ts). */}
        <section aria-labelledby="stock-chart-heading" className="min-w-0">
          <StockChartHeading title="Short interest chart" />
          <StockChartPanelLazy
            stockCode={code}
            prefsKey={`${code}:short-interest`}
            defaultView={hasShortInterest ? "short" : "combined"}
          />
        </section>
        {/* The history and the peer table render their own titles, so their
            sections are named with an aria-label, not a second visible heading. */}
        {hasShortInterest ? (
          <>
            <section aria-label="Short interest history and FAQ" className="rounded-lg border bg-card px-4 py-3">
              <Suspense fallback={null}>
                <ShortInterestHistory stockCode={code} companyName={companyName} />
              </Suspense>
            </section>
            {stock.reportedShortPositions > 0 ? (
              <ShortSqueezeSimulatorCard
                stockCode={code}
                reportedShortPositions={stock.reportedShortPositions}
                averageDailyVolume20d={stock.averageDailyVolume20d ?? 0}
                sharePriceAud={lastClose(stock) ?? 0}
                shortInterestPct={stock.percentageShorted}
                liquidityBand={stock.liquidityBand || undefined}
              />
            ) : null}
            {regimeDistribution ? (
              <>
                <ShortRegimeDistributionCard
                  stockCode={code}
                  distribution={regimeDistribution}
                />
                <PeakShortReplayCard
                  stockCode={code}
                  currentPct={regimeDistribution.currentPct}
                  maxPct={regimeDistribution.maxPct}
                />
              </>
            ) : null}
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              ASIC reports no short position in {code} in the latest data.
            </p>
            {/* With a history, its own h2 is the first heading after the h1.
                Without one the islands below (CardTitle, an h3) would follow
                the h1 directly, so this sr-only h2 keeps the outline from
                jumping a level. It names the group, not an island's title. */}
            <h2 className="sr-only">Signals and peer comparison</h2>
          </>
        )}
        <StockVerdict stockCode={code} />
        <StockSignals stockCode={code} />
        <section aria-label="Peer comparison">
          <PeerComparisonTable stockCode={code} />
        </section>
      </div>
    </>
  );
}
