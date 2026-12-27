import { notFound } from "next/navigation";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { OpenAtTop } from "~/@/components/company/open-at-top";
import { StockBreadcrumbs } from "~/@/components/company/stock-breadcrumbs";
import { StockHeader } from "~/@/components/company/stock-header";
import { StockTabNav } from "~/@/components/company/stock-tab-nav";
import { getLatestShortDate } from "~/app/actions/getLatestShortDate";
import { getShortInterestDeltas } from "./short-interest-summary";
import { loadStockOrFail } from "./stock-page-data";
import { shortObservationOnDate, STOCK_CODE_PATTERN } from "./stock-page-shared";

// The segment is ISR; the pages beneath export the trio (revalidate,
// dynamicParams, generateStaticParams). Everything fetched here runs inside
// unstable_cache (getStock, the daily series, the header logo's company
// details) — no searchParams, cookies or headers, or the whole segment goes
// dynamic.
//
// A day, the window of everything the layout reads: the sync expires a
// stock's pages through its stock:<CODE> tag when it writes that stock, so a
// shorter window only regenerates pages whose data has not changed. Next uses
// the shortest window a route's segments and reads declare, so a tab that
// reads fresher data (news, the strategy fit) keeps its own shorter one.
export const revalidate = 86400;

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ stockCode: string }>;
}

/**
 * The chrome above every tab of /shorts/[stockCode]: the breadcrumbs, the
 * compact header, the sticky tab bar, then the tab itself. Each is a block with
 * a 16px gap beneath it. What a tab shows beyond that is the tab's own, its
 * chart included: the layout renders and loads none.
 *
 * What a tab LOADS is another matter. Next merges the Overview page's client
 * manifest into every tab's (checked on 15.5.28), so the Overview's first-load chunks are
 * what any tab may inherit (a route group would not change that: Next strips
 * it from the manifest's group name). So no tab loads a chart with its page.
 * The Overview, Short interest and Strategy each fetch their chart once the
 * page is in the browser, through a client loader (stock-chart-panel-lazy.tsx,
 * strategy-levels-chart-loader.tsx). scripts/stock-chart-chunks.mjs fails the
 * perf job when a manifest gives chart code to any stock tab, or a chart route
 * stops loading its chart through its loader, and e2e/stock-tabs.spec.ts
 * checks what each tab actually downloads.
 */
export default async function StockLayout({ children, params }: LayoutProps) {
  const { stockCode: raw } = await params;
  const stockCode = raw.toUpperCase();
  if (!STOCK_CODE_PATTERN.test(stockCode)) notFound();

  // The daily series needs only the code, so its two readers start BEFORE the
  // stock is awaited: a regeneration then waits for the slower of the two
  // round-trips, not for one after the other. They feed the header's "as of"
  // date and its 30-day change. Neither reader rejects (getShortInterestDeltas
  // returns all-nulls, getLatestShortDate is caught here). The handler below is
  // for the path where the stock read throws first and nothing awaits these:
  // attached now, a late rejection from either could never surface as
  // unhandled.
  const seriesReads = Promise.all([
    getLatestShortDate(stockCode).catch((): Date | null => null),
    getShortInterestDeltas(stockCode),
  ]);
  seriesReads.catch(() => undefined);

  // 404s an unknown code and FAILS the render on a transient read, so a
  // degraded shell is never baked into the ISR cache (see stock-page-data.ts).
  // The series reads are abandoned, not awaited, on either path.
  const stock = await loadStockOrFail(stockCode);

  const [latestShortDate, deltas] = await seriesReads;
  const observation = shortObservationOnDate(deltas.latestPoint, latestShortDate);

  return (
    <DashboardLayout>
      <OpenAtTop key={stockCode} />
      <div className="mb-4">
        <StockBreadcrumbs stockCode={stockCode} />
      </div>

      <StockHeader
        stockCode={stockCode}
        stock={stock}
        change30d={observation ? deltas.change30d : null}
        withheld30d={observation ? deltas.withheld30d : undefined}
        asOf={latestShortDate}
        observation={observation}
      />

      <StockTabNav stockCode={stockCode}>{children}</StockTabNav>
    </DashboardLayout>
  );
}
