import { notFound } from "next/navigation";
import { cache } from "react";
import type { DirectorRecord } from "~/@/components/ownership/traders/director-records";
import {
  ASX_CODE,
  DIRECTOR_READ_LIMIT,
  isNamedDirectorTrade,
} from "~/@/lib/ownership/traders";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { getDirectorTrades } from "~/app/actions/getDirectorTrades";
import { getStockOrNotFound } from "~/app/actions/getStock";
import { NotFoundError } from "~/app/actions/withRetry";
import type { DirectorTrade } from "~/gen/shorts/v1alpha1/stock_pb";

/** One company's director disclosures, for both looks of the page. A server module. */

export const readDirectorTrades = cache(async (code: string) => {
  if (!ASX_CODE.test(code)) notFound();
  const trades = await getDirectorTrades(code, DIRECTOR_READ_LIMIT);
  if (!trades) throw new Error(`Director filings unavailable for ${code}`);
  // A recorded filing establishes the issuer even when it has no ASIC short series.
  if (!trades.trades.length) {
    try {
      if (!(await getStockOrNotFound(code)))
        throw new Error(`Company lookup unavailable for ${code}`);
    } catch (error) {
      if (error instanceof NotFoundError) notFound();
      throw error;
    }
  }
  return trades.trades;
});

const price = new Intl.NumberFormat("en-AU", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const value = new Intl.NumberFormat("en-AU", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const types: Record<string, string> = {
  buy: "Acquisition",
  sell: "Disposal",
  exercise_options: "Option exercise",
};

export function directorRecords(trades: DirectorTrade[]): DirectorRecord[] {
  return trades
    .filter(isNamedDirectorTrade)
    .map((t) => ({
      id: t.id,
      director: t.directorName.trim(),
      date: t.tradeDate.slice(0, 10),
      type: types[t.tradeType] ?? "Other change",
      units: t.sharesTraded.toLocaleString("en-AU"),
      price: t.pricePerShare > 0 ? price.format(t.pricePerShare) : "n/a",
      value: t.totalValue > 0 ? value.format(t.totalValue) : "n/a",
      source: safeExternalHref(t.announcementUrl),
    }));
}
