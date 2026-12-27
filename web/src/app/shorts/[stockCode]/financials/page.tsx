import { type Metadata } from "next";
import { notFound } from "next/navigation";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import {
  FilingsListedNote,
  FinancialReportsSection,
} from "~/@/components/company/financial-reports-section";
import { FinancialsTab } from "~/@/components/stocks/financials-tab";
import { latestResultSourceDocument } from "~/@/components/stocks/fundamentals-model";
import { financialResultsCopy, financialResultsEnabled } from "~/@/lib/seo/financial-results";
import { cleanCompanyName, formatCompanyName } from "~/@/lib/company-name";
import { stockTabMetadata } from "~/@/lib/seo/stock-tab-metadata";
import { stockTabTitle } from "~/@/lib/seo/stock-tab-title";
import { stockTabHref, stockTabLabel } from "~/@/lib/stocks/stock-tabs";
import { getStockFundamentals } from "~/app/actions/getStockFundamentals";
import { getLatestRbaCashRate } from "~/app/actions/getLatestRbaCashRate";
import { extractReverseDcfSeed } from "~/@/lib/valuation/reverse-dcf";
import { computeCashRunway } from "~/@/lib/valuation/cash-runway";
import { ReverseDcfCard } from "~/@/components/valuation/reverse-dcf-card-loader";
import { CashRunwayCard } from "~/@/components/valuation/cash-runway-card";
import { AnalystTearSheetExport } from "~/@/components/valuation/analyst-tear-sheet-export";
import { loadStockOrFail } from "../stock-page-data";
import { STOCK_CODE_PATTERN } from "../stock-page-shared";

// Client islands: both fetch through Connect-RPC client modules, so neither is
// rendered on the server. A static import of the tax card made this route
// answer 500 for every stock in a production build ("Element type is invalid
// ... got: undefined", the SSR failure CLAUDE.md describes for @connectrpc).
// Each comes from its "use client" loader, which holds the next/dynamic with
// ssr: false, so the server page never calls next/dynamic itself.
import { DividendHistory } from "~/@/components/company/dividend-history-loader";
import { CompanyTaxCard } from "~/@/components/company/company-tax-card-loader";
import { lastClose } from "~/@/lib/stocks/last-close";

// A day: fundamentals change when the picks job writes them, and it expires
// them by tag (fundamentals); the layout's reads are the sync's (layout.tsx).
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
  // React cache shares this read with the page. No additional read for controls.
  const data = STOCK_CODE_PATTERN.test(code) && financialResultsEnabled(code)
    ? await getStockFundamentals(code).catch(() => null)
    : null;
  const copy = (company: string) => financialResultsCopy(company, code, data);
  return stockTabMetadata({
    code,
    tab: "financials",
    title: (company) => copy(company)?.title ?? stockTabTitle(code, "Financials: Results, Ratios & Statements", company),
    description: (company) => copy(company)?.description ??
      `${company} (ASX:${code}) latest result, key ratios, income statement, balance sheet, cash flow, dividends and ATO tax transparency data.`,
    keywords: [`${code} financials`, `${code} results`, `${code} revenue`, `${code} dividend history`, `${code} annual report`],
  });
}

export default async function FinancialsPage({ params }: PageProps) {
  const code = (await params).stockCode.toUpperCase();
  if (!STOCK_CODE_PATTERN.test(code)) notFound();
  // Fundamentals: cached 24h, tag-busted by the picks job; null (the tab then
  // renders its filings and tax card only) on an older API or a failure.
  const fundamentalsPromise = getStockFundamentals(code).catch(
    (): Awaited<ReturnType<typeof getStockFundamentals>> => null,
  );
  const rbaPromise = getLatestRbaCashRate().catch(() => null);
  // 404s an unknown code and FAILS the render on a transient read, so a
  // degraded page is never baked into the ISR cache (see stock-page-data.ts).
  const stock = await loadStockOrFail(code);
  const [fundamentals, rba] = await Promise.all([
    fundamentalsPromise,
    rbaPromise,
  ]);
  const sourceDocument = latestResultSourceDocument(fundamentals);
  const companyName = cleanCompanyName(stock.name || code, code);
  const pilot = financialResultsEnabled(code)
    ? financialResultsCopy(formatCompanyName(stock.name ?? "", code), code, fundamentals)
    : null;
  const dcfSeed = fundamentals
    ? extractReverseDcfSeed({
        stockCode: code,
        fundamentals,
        stock,
        rbaCashRatePct: rba?.ratePct ?? null,
        rbaAsOf: rba?.asOf ?? null,
      })
    : null;
  const cashRunway = computeCashRunway(fundamentals);

  return (
    <>
      <BreadcrumbStructuredData
        items={[
          { label: "Stocks", href: "/stocks" },
          { label: code, href: stockTabHref(code, "overview") },
          { label: stockTabLabel("financials"), href: stockTabHref(code, "financials") },
        ]}
      />
      {pilot ? (
        <h1 className="mb-3 text-xl font-semibold tracking-tight">{pilot.title}</h1>
      ) : (
        <h1 className="sr-only">{companyName} ({code}) financials</h1>
      )}
      {/* Every card here prints its title through CardTitle, an h3, and the
          first follows the h1 directly: this h2 keeps the outline from jumping
          a level. sr-only, and it names the group rather than a card, so no
          title is said twice. */}
      <h2 className="sr-only">Results, ratios and statements</h2>
      {/* Latest result, Key ratios, the statements island, the filings, then
          dividends and the tax card LAST (docs/plans/fundamentals-coverage.md §7.1). */}
      <FinancialsTab
        stockCode={code}
        fundamentals={fundamentals}
        models={
          dcfSeed !== null || cashRunway !== null ? (
            <>
              <AnalystTearSheetExport
                data={{
                  stockCode: code,
                  companyName,
                  industry: stock.industry || stock.gicsSector || null,
                  lastReportedDate: stock.lastReportedDate || null,
                  percentageShorted: stock.percentageShorted ?? null,
                  reportedShortPositions: stock.reportedShortPositions ?? null,
                  daysToCover: stock.daysToCover ?? null,
                  sharePriceAud: dcfSeed?.sharePriceAud ?? lastClose(stock),
                  marketCapAud: dcfSeed?.marketCapAud ?? stock.marketCap ?? null,
                  dcfSeed,
                  cashRunway,
                }}
              />
              {dcfSeed ? <ReverseDcfCard seed={dcfSeed} /> : null}
              {cashRunway ? (
                <CashRunwayCard stockCode={code} summary={cashRunway} />
              ) : null}
            </>
          ) : null
        }
        filingsNote={<FilingsListedNote stockCode={code} />}
        reports={
          <FinancialReportsSection
            stockCode={code}
            sourceDocumentUrl={sourceDocument?.url ?? ""}
          />
        }
        taxCard={
          <>
            {/* DividendHistory renders its own "Dividends" title, so the section
                is named with an aria-label, not a second visible heading. */}
            <section aria-label="Dividends">
              <DividendHistory stockCode={code} />
            </section>
            <CompanyTaxCard stockCode={code} />
          </>
        }
      />
    </>
  );
}
