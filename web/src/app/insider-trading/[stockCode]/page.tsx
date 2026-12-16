import { type Metadata } from "next";
import { pageTitle } from "~/@/lib/typography";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Briefcase } from "lucide-react";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import {
  DirectorTradesExplorer,
  type DirectorExplorerRow,
} from "~/@/components/ownership/director-trades-explorer";
import {
  INTEREST_MEASURE_DEFINITIONS,
  SHORT_DISCLOSURE_BOUNDARY_NOTE,
  normalizeDirectorTrades,
  type RawDirectorTrade,
} from "~/@/lib/ownership/director-holder-events";
import {
  ASX_CODE,
  directorHref,
  isNamedDirectorTrade,
} from "~/@/lib/ownership/traders";
import { getDirectorTrades } from "~/app/actions/getDirectorTrades";
import { getStockOrNotFound } from "~/app/actions/getStock";
import { NotFoundError } from "~/app/actions/withRetry";
import { isStockIndexable } from "~/@/lib/seo/stock-indexability";
import { type GetDirectorTradesResponse } from "~/gen/shorts/v1alpha1/stock_pb";
import { type Stock } from "~/gen/stocks/v1alpha1/stocks_pb";
import { JsonLd } from "~/@/components/seo/json-ld";

// On-demand ISR: nothing renders at build, and each code generates on its
// first request and is cached for the hour. Without generateStaticParams the
// revalidate was inert and every page rendered per request
// (app/__tests__/isr-static-params.test.ts). Safe because both reads fail the
// render when they fail (app/__tests__/isr-degraded-render.test.ts).
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}

interface PageProps {
  params: Promise<{ stockCode: string }>;
}

/**
 * The codes GetStock and GetDirectorTrades accept (validateStockCode in
 * services/shorts: three or four alphanumerics). Any other is a 404 before a
 * read: the API answers it InvalidArgument, which the reads below would take
 * for a failed read, failing the render on every request.
 */
const INSIDER_CODE_PATTERN = /^[A-Z0-9]{3,4}$/;

const NOINDEX = {
  index: false,
  follow: true,
  googleBot: { index: false, follow: true },
} as const;

/**
 * The stock the page names, split by cause (loadStockOrFail's rule).
 * GetStock is backed by short-position history. A confirmed missing stock
 * can still have reviewed filings. A transient stock read throws to preserve
 * the last good cached page.
 */
async function readInsiderStock(code: string): Promise<Stock | undefined> {
  let stock: Stock | undefined;
  try {
    stock = await getStockOrNotFound(code);
  } catch (err) {
    if (err instanceof NotFoundError) return undefined;
    throw err;
  }
  if (!stock) {
    throw new Error(
      `stock data transiently unavailable for ${code}; failing the ISR render instead of caching a degraded page`,
    );
  }
  return stock;
}

/**
 * The page's trades. GetDirectorTrades never answers NotFound (a code with no
 * trades is an empty list), so undefined is always a failed read, and it
 * THROWS: cached, it would read "No director trades recorded" with zero
 * totals for the hour.
 */
async function readTrades(code: string): Promise<GetDirectorTradesResponse> {
  const response = await getDirectorTrades(code, 100);
  if (!response) {
    throw new Error(
      `director trades transiently unavailable for ${code}; failing the ISR render instead of caching an empty list`,
    );
  }
  return response;
}

function hasReviewedFilings(response: GetDirectorTradesResponse): boolean {
  return response.trades.some((trade) => trade.filingId && trade.formPage > 0);
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { stockCode } = await params;
  const code = stockCode.toUpperCase();
  const missing = { title: "Stock not found", robots: NOINDEX };
  if (!INSIDER_CODE_PATTERN.test(code)) return missing;

  // The page's own reads, so the metadata fails with the render: a failed read
  // never caches the page as indexable (or noindexed) for the hour.
  const [stock, tradesResponse] = await Promise.all([
    readInsiderStock(code),
    readTrades(code),
  ]);
  if (!stock && !hasReviewedFilings(tradesResponse)) return missing;
  const title = `${code} Director Trades & Insider Activity | ASX`;
  const description = `Director and insider trades for ${code} on the ASX, sourced from Appendix 3Y filings. Buy/sell/exercise history, share counts and disclosed prices.`;

  // Inherit the stock page's indexability gate AND noindex empty trade pages
  // so thin "No director trades recorded yet" pages stay out of the index.
  const shouldNoindex =
    !stock ||
    tradesResponse.trades.length === 0 ||
    !isStockIndexable({
      code,
      name: stock.name,
      industry: stock.industry,
      percentShorted: stock.percentageShorted,
    });

  return {
    title,
    description,
    // Omitted, never undefined, when indexable: Next merges metadata with
    // `for (key in source)`, so an own `robots: undefined` replaces the root
    // layout's robots (and its googleBot max-image-preview / max-snippet
    // directives) with nothing. Absent, the page inherits them.
    ...(shouldNoindex ? { robots: NOINDEX } : {}),
    keywords: [
      `${code} director trades`,
      `${code} insider trading`,
      `${code} Appendix 3Y`,
      `${code} director buying`,
      `${code} director selling`,
      `${code} insider sentiment`,
    ],
    openGraph: {
      title: `${title} | ${siteConfig.name}`,
      description,
      url: `${siteConfig.url}/insider-trading/${code}`,
      siteName: siteConfig.name,
      type: "website",
      locale: "en_AU",
    },
    twitter: {
      site: "@shorted___",
      creator: "@shorted___",
      card: "summary_large_image",
      title: `${title} | ${siteConfig.name}`,
      description,
    },
    alternates: {
      canonical: `${siteConfig.url}/insider-trading/${code}`,
      languages: {
        "en-AU": `${siteConfig.url}/insider-trading/${code}`,
        "en": `${siteConfig.url}/insider-trading/${code}`,
        "x-default": `${siteConfig.url}/insider-trading/${code}`,
      },
    },
  };
}

interface ApiTrade {
  id: string;
  stockCode: string;
  directorName: string;
  tradeType: string;
  sharesTraded?: bigint | number;
  pricePerShare?: number;
  totalValue?: number;
  tradeDate: string;
  announcementUrl?: string;
  securityClass?: string;
  changeDescription?: string;
  filingId?: string;
  formPage?: number;
}

/** A trade date as the API sends it (trade_date is a DATE): YYYY-MM-DD. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const toNumber = (v: bigint | number | undefined): number => {
  if (v === undefined) return 0;
  if (typeof v === "bigint") return Number(v);
  return v;
};

function serializeTrade(t: ApiTrade): RawDirectorTrade {
  return {
    id: t.id,
    stockCode: t.stockCode,
    directorName: t.directorName,
    tradeType: t.tradeType,
    sharesTraded: toNumber(t.sharesTraded),
    pricePerShare: t.pricePerShare,
    totalValue: t.totalValue,
    tradeDate: t.tradeDate,
    announcementUrl: t.announcementUrl,
    securityClass: t.securityClass,
    changeDescription: t.changeDescription,
    filingId: t.filingId,
    formPage: t.formPage,
  };
}

export default async function StockInsiderTradingPage({ params }: PageProps) {
  const { stockCode: raw } = await params;
  const code = raw.toUpperCase();
  if (!INSIDER_CODE_PATTERN.test(code)) notFound();

  const [response, stock] = await Promise.all([readTrades(code), readInsiderStock(code)]);
  if (!stock && !hasReviewedFilings(response)) notFound();

  const trades: ApiTrade[] = response.trades as unknown as ApiTrade[];
  const normalizedEvents: DirectorExplorerRow[] = normalizeDirectorTrades(
    trades.map(serializeTrade),
  ).map((event) => ({
    ...event,
    actorHref:
      ASX_CODE.test(event.stockCode) &&
      isNamedDirectorTrade({
        directorName: event.actorName,
        ...(event.units !== null ? { sharesTraded: event.units } : {}),
      })
        ? directorHref(event.stockCode, event.actorName)
        : null,
  }));
  const companyName = stock?.name?.length ? stock.name : code;
  const companyLabel = companyName === code ? code : `${companyName} (${code})`;

  const breadcrumbItems = [
    { label: "Insider Trading", href: "/insider-trading" },
    { label: code, href: `/insider-trading/${code}` },
  ];

  // The Article's dates are its trades' own: the oldest and newest trade
  // shown. They used to be `new Date()`, which under ISR told Google every
  // regeneration was a new article. A page with no dated trade states neither.
  const tradeDates = trades
    .map((t) => t.tradeDate)
    .filter((d) => ISO_DATE.test(d))
    .sort();
  const firstTrade = tradeDates[0];
  const lastTrade = tradeDates[tradeDates.length - 1];

  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: `${companyLabel} Director Trades & Insider Activity`,
    description: `Recent director trades for ${companyName} on the ASX.`,
    url: `${siteConfig.url}/insider-trading/${code}`,
    ...(firstTrade && lastTrade ? { datePublished: firstTrade, dateModified: lastTrade } : {}),
    author: {
      "@type": "Organization",
      name: "Shorted",
      url: siteConfig.url,
    },
    publisher: {
      "@type": "Organization",
      name: "Shorted",
      url: siteConfig.url,
      logo: {
        "@type": "ImageObject",
        url: siteConfig.logo.url,
        width: siteConfig.logo.width,
        height: siteConfig.logo.height,
      },
    },
    about: {
      "@type": "Corporation",
      name: companyName,
      tickerSymbol: code,
      identifier: `ASX:${code}`,
    },
  };

  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `${code} Director Trades`,
    numberOfItems: trades.length,
    itemListElement: trades.slice(0, 30).map((t, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "TradeAction",
        agent: { "@type": "Person", name: t.directorName },
        actionStatus: "https://schema.org/CompletedActionStatus",
        startTime: t.tradeDate,
        price: t.pricePerShare,
        priceCurrency: "AUD",
      },
    })),
  };

  return (
    <DashboardLayout>
      <BreadcrumbStructuredData items={breadcrumbItems} />
      <JsonLd data={article} />
      <JsonLd data={itemList} />
      <LLMMeta
        title={`${code} Director Trades`}
        description={`Director trades for ${companyName} (ASX:${code}) from Appendix 3Y filings.`}
        keywords={[`${code} insider trading`, `${code} director trades`]}
        dataSource="ASX Appendix 3Y"
        dataFrequency="daily"
        requiresAuth={false}
      />

      <section className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-primary/10 p-2">
            <Briefcase className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className={pageTitle}>
              {companyLabel} Director Trades
            </h1>
            <p className="text-sm text-muted-foreground">
              Insider activity from ASX Appendix 3Y filings.
            </p>
          </div>
        </div>
        {stock && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/shorts/${code}`}
              className="inline-flex rounded-md border bg-card px-3 py-1.5 text-sm hover:bg-muted"
            >
              ← Back to {code}
            </Link>
            <Link
              href={`/ownership/stocks/${code}`}
              prefetch={false}
              className="inline-flex rounded-md border bg-card px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Substantial holders
            </Link>
            <Link
              href="/pulse/divergence"
              prefetch={false}
              className="inline-flex rounded-md border bg-card px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Divergence signals
            </Link>
          </div>
        )}
      </section>

      <Breadcrumbs items={breadcrumbItems} />

      {normalizedEvents.length === 0 ? (
        <p className="mt-6 rounded-lg border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
          No director trades recorded for {code} yet. Check back as ASX
          Appendix 3Y filings are ingested daily.
        </p>
      ) : (
        <>
          <DirectorTradesExplorer
            stockCode={code}
            events={normalizedEvents}
            showAlertCta={Boolean(stock)}
          />
          <aside
            aria-label="Statutory disclosure definitions and boundaries"
            className="mt-4 rounded-lg border bg-muted/20 p-3.5 text-xs text-muted-foreground space-y-2"
          >
            <p className="font-medium text-foreground">
              Statutory disclosure boundary &amp; measure definitions
            </p>
            <p>{SHORT_DISCLOSURE_BOUNDARY_NOTE}</p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                <strong className="text-foreground">
                  {INTEREST_MEASURE_DEFINITIONS.director_notifiable_interest.label}:
                </strong>{" "}
                {
                  INTEREST_MEASURE_DEFINITIONS.director_notifiable_interest
                    .definition
                }
              </li>
              <li>
                <strong className="text-foreground">
                  {INTEREST_MEASURE_DEFINITIONS.relevant_voting_interest.label}:
                </strong>{" "}
                {INTEREST_MEASURE_DEFINITIONS.relevant_voting_interest.definition}
              </li>
            </ul>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={`/ownership/stocks/${code}`}
                prefetch={false}
                className="font-medium text-primary hover:underline"
              >
                Inspect {code} substantial holders (Forms 603/604/605)
              </Link>
              <Link
                href="/ownership/notices"
                prefetch={false}
                className="font-medium text-primary hover:underline"
              >
                Browse market-wide notice feed
              </Link>
            </div>
          </aside>
        </>
      )}

      <p className="mt-4 text-xs text-muted-foreground">
        Source: ASX Appendix 3Y filings (Corporations Act s205G). Director
        trades must be lodged with the ASX within 14 days of the change in
        interest. See the official{" "}
        <Link href="/methodology" className="underline">methodology</Link>.
      </p>
    </DashboardLayout>
  );
}
