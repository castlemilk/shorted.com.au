import { Suspense } from "react";
import { ExternalLink } from "lucide-react";
import { getEnrichedCompanyMetadata } from "~/app/actions/company-metadata";
import asxFinancialReports from "~/@/data/asx-financial-reports.json";
import { FILINGS_LISTED_BELOW } from "~/@/components/stocks/financials-tab";
import { Card, CardContent, CardHeader } from "~/@/components/ui/card";
import { Skeleton } from "~/@/components/ui/skeleton";
import type { FinancialReport } from "~/@/types/company-metadata";
import { FinancialReports, hasListedReports } from "./financial-reports";

// The company's filings on the stock page's Financials tab, streamed.
//
// The list comes from getStockDetails (through getEnrichedCompanyMetadata),
// which retries three times with backoff and has no request timeout. Awaiting
// it in the page body held the whole page's first byte for that budget on a
// cache miss, for a list that sits at the bottom of an inactive tab. These
// async server components read it under their own Suspense boundaries
// instead, as the page's FinancialReportsSection used to. They take
// serializable props only (the code and a URL string). The ASX catalog can
// supply filings even when the details request fails.

type AsxFiling = { id: string; title: string; date: string; type: string };

const reportCatalog: Readonly<Record<string, readonly AsxFiling[]>> =
  asxFinancialReports;

const issuerAnnouncements: Readonly<Record<string, string>> = {
  BBC: "https://www.bnk.com.au/announcements/",
  BSL: "https://www.bluescope.com/investors/news-asx-announcements",
  QAN: "https://investor.qantas.com/investors/?page=asx-announcements",
  WES: "https://www3.wesfarmers.com.au/investor-centre/company-performance-news/asx-announcements",
};

async function readReports(stockCode: string): Promise<FinancialReport[]> {
  const catalog = (Object.hasOwn(reportCatalog, stockCode) ? reportCatalog[stockCode] ?? [] : [])
    .map(({ id, title, date, type }) => ({
      title,
      date,
      type,
      source: "ASX",
      url: `https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=${id}`,
    }));
  let reports: FinancialReport[];
  try {
    reports = (await getEnrichedCompanyMetadata(stockCode))?.financial_reports ?? [];
  } catch {
    return catalog;
  }

  // Keep metadata first so a stored PDF mirror and its metadata take precedence.
  const knownUrls = new Set(reports.map(({ url }) => url));
  return [...reports, ...catalog.filter(({ url }) => !knownUrls.has(url))];
}

export interface FinancialReportsSectionProps {
  stockCode: string;
  /** The Latest result's source_document_url; "" when not filing-sourced. */
  sourceDocumentUrl: string;
}

/** The filings list once the details read resolves (exported for tests). */
export async function FinancialReportsData({
  stockCode,
  sourceDocumentUrl,
}: FinancialReportsSectionProps) {
  const reports = await readReports(stockCode);
  return (
    <FinancialReports
      reports={reports}
      stockCode={stockCode}
      sourceDocumentUrl={sourceDocumentUrl}
    />
  );
}

function FinancialReportsFallback() {
  return (
    <Card aria-hidden="true">
      <CardHeader className="pb-3">
        <Skeleton className="h-6 w-40" />
      </CardHeader>
      <CardContent className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </CardContent>
    </Card>
  );
}

/** The Financials tab's reports slot: the filings list, streamed. */
export function FinancialReportsSection({
  stockCode,
  sourceDocumentUrl,
}: FinancialReportsSectionProps) {
  const issuer = Object.hasOwn(issuerAnnouncements, stockCode)
    ? issuerAnnouncements[stockCode]
    : undefined;
  const links = [
    { label: "ASX announcements", href: `https://www.asx.com.au/markets/trade-our-cash-market/announcements.${stockCode.toLowerCase()}` },
    ...(issuer ? [{ label: "Company announcements", href: issuer }] : []),
  ];
  return (
    <>
      <Suspense fallback={<FinancialReportsFallback />}>
        <FinancialReportsData
          stockCode={stockCode}
          sourceDocumentUrl={sourceDocumentUrl}
        />
      </Suspense>
      <nav aria-label="Announcement sources" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {links.map(({ label, href }) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            {label}
            <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          </a>
        ))}
      </nav>
    </>
  );
}

/**
 * The empty state's closing sentence, only when the filings list below will
 * show at least one filing (exported for tests). The same React-cached read
 * as the list, so no second request.
 */
export async function FilingsListedNoteData({
  stockCode,
}: {
  stockCode: string;
}) {
  const reports = await readReports(stockCode);
  return hasListedReports(reports) ? <>{FILINGS_LISTED_BELOW}</> : null;
}

/** The Financials tab's filingsNote slot, streamed; nothing until it resolves. */
export function FilingsListedNote({ stockCode }: { stockCode: string }) {
  return (
    <Suspense fallback={null}>
      <FilingsListedNoteData stockCode={stockCode} />
    </Suspense>
  );
}
