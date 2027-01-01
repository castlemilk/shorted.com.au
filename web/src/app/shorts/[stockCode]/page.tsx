import { type Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CompanyInfo, {
  CompanyInfoPlaceholder,
} from "~/@/components/ui/companyInfo";
import { FundamentalsSummary } from "~/@/components/stocks/fundamentals-summary";
import { StrategyFitStrip } from "~/@/components/stocks/strategy-fit-strip";
import { RegisterStrip } from "~/@/components/stocks/register-strip";
import { StockExtraSignals } from "~/@/components/stock/stock-extra-signals";
import { StockMarketMoves } from "~/@/components/market-moves/stock-market-moves";
import { CommunityOverviewTeaser } from "~/@/components/company/community/community-overview-teaser";
import { SignedOutOnly } from "~/@/components/ui/session-gates";
import { LoginPromptBanner } from "~/@/components/ui/login-prompt-banner";
import { StockThemeChips } from "~/@/components/themes/theme-chips";
import { StockChartHeading } from "~/@/components/charts/stock-chart-section";
// The price and short-interest chart (spec D4), client-only and fetched after
// the page: why it is not a next/dynamic here is in the module.
import { StockChartPanelLazy } from "~/@/components/charts/stock-chart-panel-lazy";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { LLMMeta, StockLLMMeta } from "~/@/components/seo/llm-meta";
import { RelatedStocks } from "~/@/components/seo/related-stocks";
import { LatestWeeklyReportLink } from "~/@/components/reports/latest-weekly-report-link";
import { DigestOptInFormLazy } from "~/@/components/pulse/digest-opt-in-lazy";
import { ResearchSessionCaptureLazy } from "~/@/components/funnel/research-session-capture-lazy";
import { AiThesisBriefLazy } from "~/@/components/company/ai-thesis-brief-lazy";
import {
  investorHref,
  issuerInvestors,
} from "~/@/lib/ownership/australian-investors";
import { siteConfig } from "~/@/config/site";
import { cleanCompanyName } from "~/@/lib/company-name";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { isStockIndexable } from "~/@/lib/seo/stock-indexability";
import { thirtyDayChangeClause } from "~/@/lib/seo/short-change-clause";
import { stockOgImage } from "~/@/lib/seo/stock-tab-metadata";
import { asOfClauseFor, formatAsOfDate, isStaleShortDate } from "~/@/lib/stocks/as-of-date";
import { stockPageTitle } from "~/@/lib/seo/stock-page-title";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
// The title, summary, Dataset, header and card share one rule: a position
// that rounds to zero is never printed as 0.00% (see the module).
import { shortPercentFigure, statedShortPercent } from "~/@/lib/stocks/short-percent";
import { type StockDetails } from "~/gen/stocks/v1alpha1/stocks_pb";
import { getRelatedStocks } from "~/app/actions/getRelatedStocks";
import { getStockHeadlines } from "~/app/actions/getStockNews";
import { listEditorialTakes } from "~/app/actions/getEditorialTake";
import { fmtDate } from "~/@/components/news/take-related-data";
import { fetchLatestGrossShortSales } from "~/server/gross-short-sales";
import { fetchCashRunwayFeed } from "~/server/cash-runway";
import { fetchCommonwealthGrantsByStock } from "~/server/parliament-v2";
import { getStockOrNotFound } from "~/app/actions/getStock";
import { getStockDetails } from "~/app/actions/getStockDetails";
import { getLatestShortDate } from "~/app/actions/getLatestShortDate";
import { getDailyShortSeries } from "~/app/actions/getDailyShortSeries";
import { getStockFundamentals } from "~/app/actions/getStockFundamentals";
import {
  getStockStrategyFit,
  type StockStrategyFit,
} from "~/app/actions/getStockStrategyFit";
import { getStockRegisterStrip } from "~/app/actions/getStockRegisterStrip";
import { getStockMarketMoves } from "~/app/actions/market-moves/getMarketMoves";
import {
  ShortInterestSummary,
  getShortInterestDeltas,
} from "./short-interest-summary";
import { loadStockOrFail } from "./stock-page-data";
import { shortObservationOnDate, STOCK_CODE_PATTERN } from "./stock-page-shared";
import { JsonLd } from "~/@/components/seo/json-ld";
import { safeExternalHref } from "~/@/lib/safe-external-href";

interface PageProps {
  params: Promise<{ stockCode: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { stockCode } = await params;
  const code = stockCode.toUpperCase();

  // Try to fetch stock data for enriched metadata. Titles lead with
  // "{CODE} Short Interest" — the phrasing the per-ticker query cluster
  // actually uses (the incumbents ranking for it are stale/thin) — with the
  // live % as a freshness signal.
  let title = `${code} Short Interest | Official ASIC Data (T+4)`;
  let description = `${code} short interest from official ASIC reports. Current short %, historical trends, charts & analysis. Updated daily with T+4 delay. Free ASX short position tracking.`;
  let shouldNoindex = false;
  // The social card's content-addressed version moves with the short % (see
  // stockOgImage), so the card refreshes exactly when the data does.
  let percentShorted: number | undefined;

  try {
    const stock = await getStockOrNotFound(code);
    if (stock) {
      const companyName = stock.name ? cleanCompanyName(stock.name, code) : "";
      percentShorted = stock.percentageShorted;
      title = stockPageTitle(code, companyName, statedShortPercent(percentShorted));

      // The date of the latest ASIC report this stock appears in — NOT
      // `new Date()`. ASIC publishes T+4, so "as of <today>" describes a
      // report that does not exist yet. Null when unknown: the sentence
      // drops the clause rather than inventing a date.
      //
      // The 30-day move comes next (docs/seo-audit-2026-09.md §6.2): the
      // level is already in the title, the change is what no competitor's
      // snippet carries. The daily series is the same cached read the
      // page's history summary makes, so this costs the metadata nothing
      // extra; an unavailable series drops the clause. (Two reads in
      // flight, not a Promise.all: page-old-api.test.tsx reads the page's
      // first Promise.all as the render's critical path.)
      const asOfRead = getLatestShortDate(code);
      const series = await getDailyShortSeries(code);
      const asOf = await asOfRead;
      const observation = shortObservationOnDate(series.at(-1), asOf);
      percentShorted = observation?.pct ?? percentShorted;
      const pct = statedShortPercent(percentShorted);
      const dateStr = asOf ? formatAsOfDate(asOf) : null;
      const descName = companyName || code;
      // A stock that has dropped out of ASIC's report (delisted, or no
      // reportable short position for months) keeps its page, but its
      // snippet must not claim a live figure: AGF read "2.52% Shorted ...
      // up 2.52 points in 30 days ... Updated daily" from a 2016 report.
      const stale = isStaleShortDate(asOf);
      title = stockPageTitle(code, companyName, stale ? null : pct);
      const shortInfo = !pct
        ? `${descName} short selling data from official ASIC reports.`
        : stale && dateStr
          ? `${descName} last appeared in ASIC's short position report on ${dateStr}, at ${pct}% short.`
          : `${descName} short interest is ${pct}%${dateStr ? ` as of ${dateStr}` : ""}${observation ? thirtyDayChangeClause(series, code) : ""}.`;
      const industry = industryLabel(stock.industry);
      const industryInfo = industry ? ` Industry: ${industry}.` : "";
      description = stale
        ? `${shortInfo}${industryInfo} Full ${code} short position history, price charts and ASIC data.`
        : `${shortInfo}${industryInfo} Full ${code} short history, charts & ASIC T+4 data. Updated daily.`;

      // Index real companies (named + enriched OR meaningfully shorted), only
      // noindex genuinely thin stubs. Shared with the sitemap so the two never
      // disagree. See ~/@/lib/seo/stock-indexability. It takes stock.industry,
      // not the label above: a placeholder counts (AFI has nothing else).
      shouldNoindex = !isStockIndexable({
        code,
        name: stock.name,
        industry: stock.industry,
        percentShorted: stock.percentageShorted,
      });
    }
  } catch {
    // Fall back to default title/description if fetch fails
  }

  const ogImage = stockOgImage(code, percentShorted);

  return {
    title,
    description,
    // Omitted, not set to undefined, when indexable: Next merges metadata
    // with `for (key in source)`, so an own `robots: undefined` replaces the root
    // layout's robots (and its googleBot max-image-preview / max-snippet
    // directives) with nothing. Absent, the page inherits them.
    ...(shouldNoindex
      ? {
          robots: {
            index: false,
            follow: true,
            googleBot: { index: false, follow: true },
          },
        }
      : {}),
    keywords: [
      `${code} short position`,
      `${code} short interest`,
      `${code} ASX short selling`,
      `${code} ASIC data`,
      `${code} stock analysis`,
      `${code} bearish sentiment`,
      `how much is ${code} shorted`,
      `${code} short squeeze`,
      "ASIC short position reports",
      "ASX short selling data",
      "Australian stocks short interest",
    ],
    openGraph: {
      // No `| Shorted` suffix: `siteName` below already carries the brand, and
      // the title itself is long — appending it produced a second brand
      // mention that cards truncate the actual company name to fit.
      title,
      description,
      url: `${siteConfig.url}/shorts/${code}`,
      siteName: siteConfig.name,
      type: "article",
      locale: "en_AU",
      images: [ogImage],
    },
    twitter: {
      site: "@shorted___",
      creator: "@shorted___",
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
    alternates: {
      canonical: `${siteConfig.url}/shorts/${code}`,
      languages: {
        "en-AU": `${siteConfig.url}/shorts/${code}`,
        "en": `${siteConfig.url}/shorts/${code}`,
        "x-default": `${siteConfig.url}/shorts/${code}`,
      },
    },
  };
}

// ISR: pages are generated on first request and cached for an hour (the
// underlying per-stock data caches are 24h, tag-busted by the daily sync).
// This required every server fetch in the render tree to be ISR-safe —
// connect POSTs are forced no-store at Vercel runtime and bail the route to
// dynamic inside a revalidating render, so they all run inside
// unstable_cache (getStock, getStockDetails, getStockHeadlines, the
// evidence snapshot) or carry an explicit next.revalidate. The per-request
// auth() read (which forces dynamic) was replaced with client-side session
// gates.
export const revalidate = 86400;
export const dynamicParams = true;

// Present-but-empty on purpose: a dynamic segment is only statically
// optimized (on-demand ISR) when generateStaticParams EXISTS — without it
// every request is plain SSR and the revalidate export above is inert.
// Empty because pre-rendering ~1,600 stock pages at build would blow the
// build budget; each page generates and caches on first request instead.
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}

const Page = async ({ params }: PageProps) => {
  const { stockCode: rawStockCode } = await params;
  const stockCode = rawStockCode.toUpperCase();
  if (!STOCK_CODE_PATTERN.test(stockCode)) notFound();

  // Fundamentals (the crawlable summary paragraph). Cached 24h, tag-busted by
  // the picks job; degrades to null (the paragraph is then omitted).
  const fundamentalsPromise = getStockFundamentals(stockCode).catch(
    (): Awaited<ReturnType<typeof getStockFundamentals>> => null,
  );
  // Strategy fit (the strip). NOT in the critical Promise.all below: the
  // action throws on any failure (4 s abort, never cached) and this catch
  // hides the strip, so a slow or older API can never fail the ISR render.
  const strategyFitPromise = getStockStrategyFit(stockCode).catch(
    (err: unknown): StockStrategyFit | null => {
      console.warn(`[stock page] strategy fit unavailable for ${stockCode}:`, err);
      return null;
    },
  );
  // The register strip: who holds the stock, from the ownership service. Like
  // the fit strip it stays out of the critical Promise.all: the action throws on
  // any failure (4 s abort, never cached) and this catch hides the strip, so a
  // slow or older API never fails the ISR render.
  const registerStripPromise = getStockRegisterStrip(stockCode).catch((err: unknown) => {
    console.warn(`[stock page] register strip unavailable for ${stockCode}:`, err);
    return null;
  });
  // Market moves about the stock or naming it, as the market-moves workflow
  // posted them. Out of the critical Promise.all like the strips above: the
  // action never rejects (a 4 s abort, [] on any failure, never cached), so a
  // slow or older API hides the card and never fails the ISR render. Tagged
  // market-moves:stock:<CODE>, which the API revalidates after each change.
  const marketMovesPromise = getStockMarketMoves(stockCode);
  // Three headlines for the digest; the full feed is the News tab.
  const stockNewsPromise = getStockHeadlines(stockCode, 3);
  // Original Shorted editorial analysis (/news/<slug>) tagged to this stock.
  // Kept outside the critical Promise.all so a transient news-service error
  // hides the card rather than failing the ISR render.
  const editorialTakesPromise = listEditorialTakes(3, 0, stockCode)
    .then((res) =>
      (res?.takes ?? []).filter(
        (t) => Boolean(t.slug && t.headline && t.publishedAt),
      ),
    )
    .catch(() => []);
  // Date of the latest ASIC report containing this stock — the schema's
  // "as of". Never `new Date()`: ASIC publishes T+4.
  const latestShortDatePromise = getLatestShortDate(stockCode).catch(
    (): Date | null => null,
  );
  // The About card's two reads, neither in the critical Promise.all below. The
  // company details are cached (the header's logo reads the same entry) and
  // degrade to no description; the deltas are the daily series, React-cached
  // and shared with the layout's header, and come back all-nulls on a failure.
  const stockDetailsPromise = getStockDetails(stockCode).catch(
    (): StockDetails | null => null,
  );
  const deltasPromise = getShortInterestDeltas(stockCode);
  const grossShortPromise = fetchLatestGrossShortSales({ stock: stockCode, limit: 1 })
    .then((res) => res.items[0] ?? null)
    .catch(() => null);
  const cashRunwayPromise = fetchCashRunwayFeed({ stock: stockCode, limit: 1 })
    .then((res) => res.items[0] ?? null)
    .catch(() => null);
  const commonwealthGrantsPromise = fetchCommonwealthGrantsByStock(stockCode, 5).catch(() => []);

  // 404s an unknown code and FAILS the render on a transient read, so a
  // degraded page is never baked into the ISR cache (see stock-page-data.ts).
  // getRelatedStocks degrades to an empty result on its own and never rejects.
  const [stock, relatedData] = await Promise.all([
    loadStockOrFail(stockCode),
    getRelatedStocks(stockCode),
  ]);

  const fundamentals = await fundamentalsPromise;
  const strategyFit = await strategyFitPromise;
  const registerStrip = await registerStripPromise;
  const marketMoves = await marketMovesPromise;
  const newsArticles = await stockNewsPromise;
  const editorialTakes = await editorialTakesPromise;
  const latestShortDate = await latestShortDatePromise;
  const stockDetails = await stockDetailsPromise;
  const deltas = await deltasPromise;
  const [grossShort, cashRunway, commonwealthGrants] = await Promise.all([
    grossShortPromise,
    cashRunwayPromise,
    commonwealthGrantsPromise,
  ]);
  const asOfIso = latestShortDate ? latestShortDate.toISOString().slice(0, 10) : null;
  const asOfClause = asOfClauseFor(latestShortDate);
  const companyName = cleanCompanyName(stock.name || stockCode, stockCode);
  // The About card's description. The enriched summary when there is one, else
  // the plain one; whitespace alone is nothing, and the paragraph is left out.
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- intentional: proto string fields default to "" which must fall through to the next summary
  const description = (stockDetails?.enhancedSummary || stockDetails?.summary || "").trim();
  const observation = shortObservationOnDate(deltas.latestPoint, latestShortDate);
  const shortPct = observation?.pct ?? (stock.percentageShorted > 0 ? stock.percentageShorted : undefined);
  // The level the Dataset states and the figure the summary shows: none and
  // "<0.01%" for a position that rounds to zero, as the title has it.
  const statedPct = statedShortPercent(shortPct);
  const shortFigure = shortPercentFigure(shortPct);
  const shortPositions = observation?.reportedShortPositions;
  const sharesOnIssue = observation?.totalProductInIssue;
  // "" for none, and for the ASX's "Not Applic" of an ETF or a trust: no
  // sentence or meta tag on the page names a placeholder as an industry.
  const industry = industryLabel(stock.industry);

  const breadcrumbItems = [
    { label: "Stocks", href: "/stocks" },
    { label: stockCode, href: `/shorts/${stockCode}` },
  ];

  return (
    <>
      <BreadcrumbStructuredData items={breadcrumbItems} />
      <LLMMeta
        title={`${stockCode} Stock Analysis - Short Position Data`}
        description={`Comprehensive analysis of ${stockCode} short positions on the ASX. View real-time charts, company profile, and short interest data for ${stockCode} shares.`}
        keywords={[
          `${stockCode} short position`,
          `${stockCode} ASX`,
          `${stockCode} stock analysis`,
          `${stockCode} short interest`,
          "short selling data",
          "Australian stocks",
        ]}
        url={`${siteConfig.url}/shorts/${stockCode}`}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={asOfIso ?? undefined}
        requiresAuth={false}
      />
      <StockLLMMeta
        stockCode={stockCode}
        companyName={companyName}
        industry={industry}
        sector={industry}
        shortPercentage={shortPct}
        currentShortPosition={shortPositions}
      />

      {(() => {
        // asOfIso / asOfClause are hoisted to the page body above — the
        // About card's visible summary and the layout's header state the same
        // "as of" (asOfClauseFor, formatAsOfDate), and the three must not
        // disagree.
        const positionsDisplay = shortPositions === undefined
          ? null
          : new Intl.NumberFormat("en-AU").format(shortPositions);
        const datasetSchema = {
          "@context": "https://schema.org",
          "@type": "Dataset",
          name: `${companyName} (${stockCode}) Short Position History`,
          description: `Daily ASIC-reported short positions and short interest % for ${companyName} (ASX:${stockCode}).`,
          url: `${siteConfig.url}/shorts/${stockCode}`,
          identifier: `ASX:${stockCode}`,
          isAccessibleForFree: true,
          ...(asOfIso ? { dateModified: asOfIso } : {}),
          keywords: [
            `${stockCode} short interest`,
            `${stockCode} short position`,
            "ASIC short position data",
            "ASX short selling",
          ],
          creator: {
            "@type": "Organization",
            name: siteConfig.name,
            url: siteConfig.url,
          },
          sourceOrganization: {
            "@type": "Organization",
            name: "Australian Securities and Investments Commission",
            url: "https://asic.gov.au/regulatory-resources/markets/short-selling/",
          },
          temporalCoverage: asOfIso ? `2010-06-01/${asOfIso}` : "2010-06-01/..",
          variableMeasured: [
            {
              "@type": "PropertyValue",
              name: "percentShort",
              unitText: "PERCENT",
              ...(shortPct === 0 ? { value: 0 } : statedPct ? { value: Number(statedPct) } : {}),
            },
            {
              "@type": "PropertyValue",
              name: "reportedShortPositions",
              unitText: "shares",
              ...(shortPositions !== undefined ? { value: shortPositions } : {}),
            },
            {
              "@type": "PropertyValue",
              name: "totalProductInIssue",
              unitText: "shares",
              ...(sharesOnIssue !== undefined ? { value: sharesOnIssue } : {}),
            },
          ],
          about: {
            "@type": "Corporation",
            name: companyName,
            tickerSymbol: stockCode,
          },
        };
        // Corporation schema with sameAs anchors so Google's Knowledge
        // Graph treats this page as the canonical hub for [stockCode]'s
        // short-selling entity. ASX + Bloomberg URLs are deterministic.
        // Wikipedia/Wikidata require per-stock lookup — handled in a
        // follow-up enrichment pass.
        const cleanName = companyName;
        const corporationSchema = {
          "@context": "https://schema.org",
          "@type": "Corporation",
          name: cleanName,
          legalName: cleanName,
          tickerSymbol: stockCode,
          identifier: `ASX:${stockCode}`,
          ...(stock.logoUrl ? { logo: stock.logoUrl, image: stock.logoUrl } : {}),
          // no `naics`: it expects a numeric NAICS code, not a GICS name
          sameAs: [
            `https://www.asx.com.au/markets/company/${stockCode}`,
            `https://www.bloomberg.com/profile/company/${stockCode}:AU`,
            `https://au.finance.yahoo.com/quote/${stockCode}.AX`,
            `https://www.google.com/finance/quote/${stockCode}:ASX`,
            `https://simplywall.st/stocks/au/none/asx-${stockCode.toLowerCase()}`,
          ],
          subjectOf: {
            "@type": "WebPage",
            url: `${siteConfig.url}/shorts/${stockCode}`,
            name: `${companyName} (${stockCode}) Short Position`,
          },
        };
        return (
          <>
            <JsonLd data={datasetSchema} />
            <JsonLd data={corporationSchema} />
            {/* Crawler/LLM summary — kept in the SSR DOM for SEO + AI bots but
                visually hidden (sr-only, not display:none, so it stays indexed
                and in the a11y tree). The same facts are shown visibly in the
                layout's StockHeader, the chart and the About card below. */}
            <section
              aria-label={`${stockCode} short interest summary`}
              className="sr-only"
            >
              <h1 className="text-xl md:text-2xl font-bold tracking-tight">
                {companyName} ({stockCode}) Short Interest
              </h1>
              <p className="mt-2 text-sm md:text-base text-muted-foreground leading-relaxed">
                {shortFigure ? (
                  <>
                    {companyName} (ASX:{stockCode}) had{" "}
                    <strong className="text-foreground">
                      {shortFigure}
                    </strong>{" "}
                    of shares reported as short positions {asOfClause}
                    {positionsDisplay ? `, representing ${positionsDisplay} shares` : ""}.
                    {industry ? ` ${companyName} operates in the ${industry} industry.` : ""}
                    {" "}Source: ASIC short position report (T+4 delay).
                  </>
                ) : shortPct === 0 ? (
                  <>
                    {companyName} (ASX:{stockCode}) had no reportable short
                    positions {asOfClause}.
                    {industry ? ` ${companyName} operates in the ${industry} industry.` : ""}
                  </>
                ) : (
                  <>Reported short interest is unavailable for {companyName} (ASX:{stockCode}).</>
                )}
              </p>
              <p className="mt-4 text-xs text-muted-foreground">
                Source: official ASIC short position report, T+4 delay.{" "}
                <a href="/methodology" className="underline hover:no-underline">
                  Methodology
                </a>
                {" · "}
                <a href="/disclaimer" className="underline hover:no-underline">
                  Disclaimer — not financial advice
                </a>
                .
              </p>
            </section>
          </>
        );
      })()}

      {/* The chart is this tab's first block: the price and the short interest
          are what the visitor came for. Its settings (period, view, indicators) are
          kept per stock and per tab across a tab switch (chart-prefs.ts). */}
      <section aria-labelledby="stock-chart-heading" className="mb-4 min-w-0">
        <StockChartHeading />
        <StockChartPanelLazy
          stockCode={stockCode}
          prefsKey={`${stockCode}:overview`}
          defaultView="combined"
        />
      </section>

      {/* About: who the company is, the short-interest prose, and the themes it
          belongs to, in one card. The header above the tabs carries the numbers;
          this carries the words, so they leave the chrome of every other tab. */}
      <section
        aria-labelledby="overview-about-heading"
        className="mb-4 rounded-lg border bg-card px-4 py-3"
      >
        <h2 id="overview-about-heading" className="text-sm font-medium">
          About {companyName}
        </h2>
        {description ? (
          <p className="mt-1 line-clamp-3 text-sm text-foreground">
            {description}
          </p>
        ) : null}
        <Link
          href={stockTabHref(stockCode, "company")}
          prefetch={false}
          className="inline-flex min-h-6 items-center text-xs text-primary hover:underline"
        >
          Company profile →
        </Link>
        <div className="mt-3">
          <ShortInterestSummary
            variant="bare"
            stockCode={stockCode}
            companyName={companyName}
            industry={industry}
            shortPct={shortPct}
            shortPositions={shortPositions}
            asOfClause={asOfClause}
            deltas={observation ? deltas : {
              change7d: null, change30d: null, change90d: null,
              peakPct: null, peakDate: null,
            }}
          />
        </div>
        <StockThemeChips stockCode={stockCode} className="mt-3" />
      </section>

      {/* Signed-out breadcrumb to login — client-gated; the slot is always in
          the server HTML and critical CSS reserves its height under html.anon
          (see layout.tsx at the root) so it never shifts the page. One line,
          on the Overview only. The frame is `empty:hidden`: dismissing the
          banner renders it null, and a bare frame would leave its 2px of
          border behind as a sliver above the grid. */}
      <div className="login-slot">
        <SignedOutOnly>
          <div className="overflow-hidden rounded-lg border border-primary/20 empty:hidden">
            <LoginPromptBanner />
          </div>
        </SignedOutOnly>
      </div>

      <div className="grid min-w-0 grid-cols-1 items-start gap-4 md:gap-6 lg:grid-cols-[minmax(0,1fr)_310px]">
        <div className="flex min-w-0 flex-col gap-4 md:gap-6">
          {/* Short interest digest: the weekly-report context link (an
              internal link into the ~200 dated reports) and the way in. */}
          <section
            aria-labelledby="overview-short-interest-heading"
            className="rounded-lg border bg-card px-4 py-3"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="overview-short-interest-heading" className="text-sm font-medium">
                Short interest
              </h2>
              <Link
                href={stockTabHref(stockCode, "short-interest")}
                prefetch={false}
                className="text-xs text-primary hover:underline"
              >
                History &amp; FAQ →
              </Link>
            </div>
            <Suspense fallback={null}>
              <LatestWeeklyReportLink
                variant="inline"
                label="Weekly context:"
                className="mt-2"
              />
            </Suspense>
          </section>

          {strategyFit ? <StrategyFitStrip fit={strategyFit} /> : null}
          {registerStrip ? <RegisterStrip strip={registerStrip} /> : null}
          <StockMarketMoves stockCode={stockCode} moves={marketMoves} />

          {/* Crawlable fundamentals paragraph; omitted (never guessed) without
              a held result. The full statements live on the Financials tab. */}
          <div className="flex flex-col gap-2">
            <FundamentalsSummary
              stockCode={stockCode}
              companyName={companyName}
              fundamentals={fundamentals}
            />
            <Link
              href={stockTabHref(stockCode, "financials")}
              prefetch={false}
              className="self-end text-xs text-primary hover:underline"
            >
              Full financials →
            </Link>
          </div>

          {editorialTakes.length > 0 && (
            <section
              aria-label={`Shorted editorial analysis on ${stockCode}`}
              className="rounded-lg border bg-card"
            >
              <div className="flex items-center justify-between px-4 py-3">
                <h2 className="text-sm font-medium">
                  Shorted editorial analysis on {stockCode}
                </h2>
                <Link
                  href="/news"
                  prefetch={false}
                  className="text-xs text-primary hover:underline"
                >
                  All Shorted Takes
                </Link>
              </div>
              <ul className="divide-y border-t">
                {editorialTakes.map((take) => {
                  const published = fmtDate(take.publishedAt);
                  return (
                    <li key={take.slug} className="px-4 py-2.5">
                      <Link
                        href={`/news/${take.slug}`}
                        prefetch={false}
                        className="text-sm font-medium leading-snug hover:text-primary hover:underline"
                      >
                        {take.headline}
                      </Link>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Shorted News Desk{published ? ` · ${published}` : ""}
                        {take.wordCount > 0 ? ` · ${take.wordCount} words` : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {newsArticles.length > 0 && (
            <div className="rounded-lg border bg-card">
              <div className="flex items-center justify-between px-4 py-3">
                <h2 className="text-sm font-medium">Latest {stockCode} news</h2>
                <Link
                  href={stockTabHref(stockCode, "news")}
                  prefetch={false}
                  className="text-xs text-primary hover:underline"
                >
                  All news
                </Link>
              </div>
              <ul className="divide-y border-t">
                {newsArticles.map((article) => (
                  <li key={article.id || article.url} className="px-4 py-2.5">
                    <a
                      href={safeExternalHref(article.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm leading-snug hover:text-primary hover:underline"
                    >
                      {article.headline}
                    </a>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {article.source}
                      {article.publishedAtIso
                        ? ` · ${new Date(article.publishedAtIso).toLocaleDateString("en-AU", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}`
                        : null}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4 md:gap-6">
          <Suspense fallback={<CompanyInfoPlaceholder />}>
            <CompanyInfo stockCode={stockCode} />
          </Suspense>

          {relatedData.stocks.length > 0 && (
            <RelatedStocks
              stocks={relatedData.stocks}
              currentStock={stockCode}
              industrySlug={relatedData.industrySlug}
              title={`More ${relatedData.industry} Stocks`}
              description="Other shorted stocks in this sector"
            />
          )}

          {(() => {
            const notableInvestors = issuerInvestors(stockCode);
            if (notableInvestors.length === 0) return null;
            return (
              <section
                aria-label={`Notable Australian investors linked to ${stockCode}`}
                className="rounded-lg border bg-card px-4 py-3 text-sm"
              >
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Notable investors in {stockCode}
                </p>
                <ul className="mt-2 space-y-1.5">
                  {notableInvestors.map((inv) => (
                    <li key={inv.slug}>
                      <Link
                        href={investorHref(inv.slug)}
                        prefetch={false}
                        className="text-primary hover:underline"
                      >
                        {inv.name} →
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })()}

          <StockExtraSignals
            stockCode={stockCode}
            grossShort={grossShort}
            cashRunway={cashRunway}
            grants={commonwealthGrants}
          />

          <nav
            aria-label="Short selling resources"
            className="rounded-lg border bg-card px-4 py-3 text-sm"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Explore
            </p>
            <ul className="mt-2 space-y-1.5">
              <li><Link href="/short-flow" prefetch={false} className="text-primary hover:underline">ASX T+1 daily gross short sales</Link></li>
              <li><Link href="/cash-runway" prefetch={false} className="text-primary hover:underline">Appendix 4C/5B cash runway screener</Link></li>
              <li><Link href={`/insider-trading/${stockCode}`} prefetch={false} className="text-primary hover:underline">{stockCode} director trades (Appendix 3Y)</Link></li>
              <li><Link href={`/strategies/short-backtest?code=${encodeURIComponent(stockCode)}`} prefetch={false} className="text-primary hover:underline">Backtest {stockCode} short rules</Link></li>
              <li><Link href="/pulse/divergence" className="text-primary hover:underline">Short vs register divergence signals</Link></li>
              <li><Link href="/top" className="text-primary hover:underline">Most shorted ASX stocks</Link></li>
              <li><Link href="/battlegrounds" className="text-primary hover:underline">Short squeeze candidates</Link></li>
              <li><Link href="/statistics" className="text-primary hover:underline">ASX short selling statistics</Link></li>
              <li><Link href="/learn/how-to-short-the-asx" className="text-primary hover:underline">How to short the ASX</Link></li>
            </ul>
          </nav>

          <section
            aria-label={`${stockCode} alert and weekly briefing`}
            className="rounded-lg border border-primary/25 bg-card px-4 py-3.5 space-y-3"
          >
            <div className="space-y-1">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                Track {stockCode}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Get emailed if {stockCode} short interest crosses your threshold,
                or receive the free Sunday ASX Short-Squeeze Digest.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Link
                href={`/alerts?stock=${encodeURIComponent(stockCode)}`}
                prefetch={false}
                className="inline-flex h-8 items-center rounded-md bg-primary px-3 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Set {stockCode} alert →
              </Link>
              <Link
                href={`/strategies/short-backtest?code=${encodeURIComponent(stockCode)}`}
                prefetch={false}
                className="inline-flex h-8 items-center rounded-md border border-border bg-background px-2.5 font-mono text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                Backtest {stockCode}
              </Link>
            </div>
            <DigestOptInFormLazy source="stock" compact />
          </section>

          <AiThesisBriefLazy
            stockCode={stockCode}
            companyName={companyName}
            industry={industry}
            shortPct={shortPct ?? null}
            change30d={deltas.change30d}
            asOfDate={asOfIso}
            reportedShortPositions={shortPositions ?? null}
            totalProductInIssue={sharesOnIssue ?? null}
          />

          <CommunityOverviewTeaser stockCode={stockCode} />

          {/* The dossier itself is on the Company tab (a signed-in surface);
              the Overview keeps only the way in, and only for the signed out. */}
          <SignedOutOnly>
            <div className="rounded-lg border border-primary/20 bg-card px-4 py-3 text-sm">
              <p className="font-medium">{stockCode} intelligence dossier</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Public-source evidence for this company, with industry drill-up links.
              </p>
              <Link
                href={stockTabHref(stockCode, "company")}
                prefetch={false}
                className="mt-2 inline-block text-xs text-primary hover:underline"
              >
                Sign in to unlock on the Company tab →
              </Link>
            </div>
          </SignedOutOnly>
        </div>
      </div>
      <ResearchSessionCaptureLazy stockCode={stockCode} />
    </>
  );
};

export default Page;
