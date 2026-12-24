import { STOCK_TABS, type StockTabId } from "~/@/lib/stocks/stock-tabs";

/**
 * The open tab, from the path below the stock's layout: `/` is the overview and `/company` is
 * Company. The bar and the trail are drawn in that layout, and a layout sees only what is under it.
 */
export function openStockTab(below: string): StockTabId {
  const segment = below.split("/")[1] ?? "";
  return STOCK_TABS.find((tab) => tab.segment === segment)?.id ?? "overview";
}
