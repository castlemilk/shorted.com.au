import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import "~/styles/uplift/chart.css";
import "~/styles/uplift/kept.css";
import "~/styles/uplift/stock.css";
import { OpenAtTop } from "~/@/components/company/open-at-top";
import { UpliftStockHeader } from "~/@/components/uplift/stock/stock-header";
import { UpliftStockTabs } from "~/@/components/uplift/stock/stock-tabs";
import { getShortInterestDeltas } from "~/app/shorts/[stockCode]/short-interest-summary";
import { loadStockOrFail } from "~/app/shorts/[stockCode]/stock-page-data";
import {
  shortObservationOnDate,
  STOCK_CODE_PATTERN,
} from "~/app/shorts/[stockCode]/stock-page-shared";
import { getLatestShortDate } from "~/app/actions/getLatestShortDate";

/** A day, as the current layout: a stock's own tag refreshes its pages when it is written. */
export const revalidate = 86400;

/**
 * The uplift of `app/shorts/[stockCode]/layout.tsx`: the same reads in the same order and the
 * same failure rules (that file says why), under the new header and tab bar.
 */
export default async function UpliftStockLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ stockCode: string }>;
}) {
  const stockCode = (await params).stockCode.toUpperCase();
  if (!STOCK_CODE_PATTERN.test(stockCode)) notFound();

  const seriesReads = Promise.all([
    getLatestShortDate(stockCode).catch((): Date | null => null),
    getShortInterestDeltas(stockCode),
  ]);
  seriesReads.catch(() => undefined);
  const stock = await loadStockOrFail(stockCode);
  const [asOf, deltas] = await seriesReads;
  const observation = shortObservationOnDate(deltas.latestPoint, asOf);

  return (
    <main id="content" className="sh-page sh-page--stock">
      <OpenAtTop key={stockCode} />
      <UpliftStockHeader
        stockCode={stockCode}
        stock={stock}
        change30d={observation ? deltas.change30d : null}
        withheld30d={observation ? deltas.withheld30d : undefined}
        asOf={asOf}
        observation={observation}
      />
      <UpliftStockTabs stockCode={stockCode}>{children}</UpliftStockTabs>
    </main>
  );
}
