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
import { DirectorTradesExplorer } from "~/@/components/ownership/director-trades-explorer";
import {
  INTEREST_MEASURE_DEFINITIONS,
  SHORT_DISCLOSURE_BOUNDARY_NOTE,
} from "~/@/lib/ownership/director-holder-events";
import { isStockIndexable } from "~/@/lib/seo/stock-indexability";
import { JsonLd } from "~/@/components/seo/json-ld";
import {
  INSIDER_CODE_PATTERN,
  hasReviewedFilings,
  insiderJsonLd,
  insiderRows,
  readInsiderStock,
  readTrades,
} from "./trades-data";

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

const NOINDEX = {
  index: false,
  follow: true,
  googleBot: { index: false, follow: true },
} as const;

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

export default async function StockInsiderTradingPage({ params }: PageProps) {
  const { stockCode: raw } = await params;
  const code = raw.toUpperCase();
  if (!INSIDER_CODE_PATTERN.test(code)) notFound();

  const [response, stock] = await Promise.all([readTrades(code), readInsiderStock(code)]);
  if (!stock && !hasReviewedFilings(response)) notFound();

  const normalizedEvents = insiderRows(response);
  const companyName = stock?.name?.length ? stock.name : code;
  const companyLabel = companyName === code ? code : `${companyName} (${code})`;

  const breadcrumbItems = [
    { label: "Insider Trading", href: "/insider-trading" },
    { label: code, href: `/insider-trading/${code}` },
  ];

  const { article, itemList } = insiderJsonLd({ code, companyName, companyLabel, response });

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
