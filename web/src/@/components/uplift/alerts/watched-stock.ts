import { formatCompanyName } from "~/@/lib/company-name";
import type { StockMatch } from "../search/data";
import type { Watched } from "./use-alert-setup";

export const watchedStock = (stock: StockMatch): Watched => ({
  scope: "stock",
  target: stock.productCode,
  name: formatCompanyName(stock.name, stock.productCode) || stock.productCode,
  pct: stock.percentageShorted,
  industry: stock.industry,
});
