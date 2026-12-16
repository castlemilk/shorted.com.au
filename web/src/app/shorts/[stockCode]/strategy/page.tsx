import Link from "next/link";
import { type Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { RegimeBanner } from "~/@/components/picks/regime-banner";
import {
  StrategyFitPanel,
  sortFitsByStrength,
} from "~/@/components/strategy/strategy-fit-panel";
import { cleanCompanyName } from "~/@/lib/company-name";
import {
  notEvaluatedCopy,
  notEvaluatedHeading,
} from "~/@/lib/strategies/evidence";
import { formatDate } from "~/@/lib/fundamentals/format";
import { stockTabMetadata } from "~/@/lib/seo/stock-tab-metadata";
import { stockTabTitle } from "~/@/lib/seo/stock-tab-title";
import { stockTabHref, stockTabLabel } from "~/@/lib/stocks/stock-tabs";
import {
  getStockStrategyFit,
  type StockStrategyFit,
} from "~/app/actions/getStockStrategyFit";
import { getStrategies } from "~/app/actions/getStrategies";
import { loadStockOrFail } from "../stock-page-data";
import { STOCK_CODE_PATTERN } from "../stock-page-shared";

// Client island: the chart reads prices through Connect-RPC, so it is
// client-only. Its "use client" loader holds the next/dynamic with ssr: false,
// and starts the chart's download while the page hydrates.
// It reads 1y of prices, the period those panels open on, so a visitor who came
// from one of them on that period finds the queries in TanStack Query's cache;
// one who lands here directly makes the requests itself. Its placeholder is the
// island's own height, so the panels
// below do not shift when it hydrates: the control row 30 (a 24px button, 4px
// of padding and 2px of border) + gap 12 + the chart 360 + gap 12 + one caption
// row 16 = 430, measured in Chromium with this project's Tailwind build at
// desktop widths. Each further caption row adds 20 and each row the controls
// wrap onto adds 28, so a narrow screen, where both wrap, still shifts.
import { StrategyLevelsChart } from "~/@/components/strategy/strategy-levels-chart-loader";

// On-demand ISR: the empty generateStaticParams is what makes the segment
// statically optimisable; without it revalidate is inert (see the overview).
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}

interface PageProps {
  params: Promise<{ stockCode: string }>;
}

// One read per request shared by generateMetadata and the page. The action
// THROWS on failure; the page rethrows so a failed fit is never cached as an
// empty tab, and metadata fails open (no noindex) on the same failure.
const loadFit = cache(
  async (code: string): Promise<StockStrategyFit | null> => {
    try {
      return await getStockStrategyFit(code);
    } catch (err) {
      console.warn(`[strategy tab] strategy fit unavailable for ${code}:`, err);
      return null;
    }
  },
);

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const code = (await params).stockCode.toUpperCase();
  const fit = STOCK_CODE_PATTERN.test(code) ? await loadFit(code) : null;
  return stockTabMetadata({
    code,
    tab: "strategy",
    title: (company) =>
      stockTabTitle(code, "Strategy Fit: Breakout, CANSLIM & Trend", company),
    description: (company) =>
      `How ${company} (ASX:${code}) reads against the Zanger breakout, CAN SLIM, Minervini trend, crowded-short and quality-compounder rules today, with the levels drawn on the chart.`,
    keywords: [
      `${code} breakout`,
      `${code} CANSLIM`,
      `${code} trend template`,
      `${code} stock picker`,
    ],
    forceNoindex: fit !== null && !fit.inUniverse,
  });
}

export default async function StrategyPage({ params }: PageProps) {
  const code = (await params).stockCode.toUpperCase();
  if (!STOCK_CODE_PATTERN.test(code)) notFound();
  // The stock read 404s an unknown code and FAILS the render on a transient
  // read, so a degraded page is never baked into the ISR cache (see
  // stock-page-data.ts). The layout made the same read, which is cached.
  const [stock, fit, strategies] = await Promise.all([
    loadStockOrFail(code),
    loadFit(code),
    getStrategies(),
  ]);
  if (!fit) {
    throw new Error(
      `strategy fit unavailable for ${code}; failing ISR render instead of caching an empty tab`,
    );
  }
  const definitions = new Map(
    (strategies?.strategies ?? []).map((s) => [s.id, s]),
  );
  const companyName = cleanCompanyName(stock.name || code, code);
  const ordered = sortFitsByStrength(fit.fits);
  const pricesTo = formatDate(fit.asOf);

  return (
    <>
      <BreadcrumbStructuredData
        items={[
          { label: "Stocks", href: "/stocks" },
          { label: code, href: stockTabHref(code, "overview") },
          {
            label: stockTabLabel("strategy"),
            href: stockTabHref(code, "strategy"),
          },
        ]}
      />
      <h1 className="sr-only">
        {companyName} ({code}) strategy fit
      </h1>
      <div className="flex min-w-0 flex-col gap-4 md:gap-6">
        {/* The phone form: below `sm` the banner keeps the pill, the date and
            the verdict and drops the four readouts and the ladder (spec D4).
            The whole gauge was 347px on a 390px phone, which put the levels
            chart's plot at 854px, under the 844px fold. /strategies shows all of
            it. */}
        <RegimeBanner regime={fit.regime} compact />

        {!fit.inUniverse ? (
          <section
            aria-labelledby="not-evaluated-heading"
            className="rounded-lg border bg-card px-4 py-3 text-sm"
          >
            <h2 id="not-evaluated-heading" className="font-medium">
              {notEvaluatedHeading(fit.ineligibleReason)}
            </h2>
            {/* The universe is mv_price_features, which admits a stock only with
                at least 60 sessions in the last 400 days (000130, `WHERE
                r.n_sessions >= 60`). The 40 in that file is the base window,
                not the threshold. */}
            {/* The stored reason names why the picker did not read the stock on
                the session; the 60-session explanation is the short-history case. */}
            <p className="mt-1 text-muted-foreground">
              {notEvaluatedCopy({
                eligible: false,
                ineligibleReason: fit.ineligibleReason,
                sessionDate: fit.sessionDate,
                asOf: fit.asOf,
              })}
            </p>
            {fit.ineligibleReason === undefined ||
            fit.ineligibleReason === "short_history" ? (
              <p className="mt-1 text-muted-foreground">
                The picker reads a stock only with at least 60 sessions of price
                history in the last 400 days, and it holds fewer than that for{" "}
                {code} today.
              </p>
            ) : null}
            <p className="mt-1 text-muted-foreground">
              See what it does read on the{" "}
              <Link
                href="/strategies"
                prefetch={false}
                className="text-primary hover:underline"
              >
                stock picker
              </Link>
              .
            </p>
          </section>
        ) : (
          <>
            {/* The chart prints no title of its own, so this heading names it.
                The id is a hash target (#strategy-chart): scroll-mt-[124px] is
                the 64px site header, the 44px docked tab bar and 16px of air,
                so a link lands with the heading in view, not under the bars. */}
            <section
              aria-labelledby="strategy-chart-heading"
              id="strategy-chart"
              className="flex scroll-mt-[124px] flex-col gap-2"
            >
              <h2 id="strategy-chart-heading" className="text-sm font-medium">
                Levels on the chart
              </h2>
              <StrategyLevelsChart
                stockCode={code}
                fits={ordered}
                priceFeatures={fit.priceFeatures}
              />
            </section>
            {ordered.map((row) => (
              <StrategyFitPanel
                key={row.strategyId}
                fit={row}
                definition={definitions.get(row.strategyId) ?? null}
              />
            ))}
          </>
        )}

        <p className="text-[11px] text-muted-foreground">
          {pricesTo ? `Prices to ${pricesTo} · ` : ""}Mechanical readings of
          published rules, not recommendations ·{" "}
          <Link
            href="/disclaimer"
            prefetch={false}
            className="underline underline-offset-4 hover:text-foreground"
          >
            Not financial advice
          </Link>
        </p>
      </div>
    </>
  );
}
