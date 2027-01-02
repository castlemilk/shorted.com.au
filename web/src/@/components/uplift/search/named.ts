import { create } from "@bufbuild/protobuf";
import { screenStocks } from "~/app/actions/screenStocks";
import { ScreenerFiltersSchema, ScreenerSortField, SortDirection } from "~/gen/shorts/v1alpha1/screener_pb";
import { industryLabel } from "~/@/lib/industry-placeholder";
import type { StockMatch } from "./data";

/** Some stocks by their codes, with their names and how much of each is sold short. */
export async function namedStocks(codes: readonly string[]): Promise<StockMatch[]> {
  const answer = await screenStocks(
    create(ScreenerFiltersSchema, { productCodes: [...codes] }),
    ScreenerSortField.SHORT_PCT,
    SortDirection.DESC,
    codes.length,
  );
  return (answer?.stocks ?? [])
    // An older service answers with every stock.
    .filter(({ stockCode }) => codes.includes(stockCode))
    .map(({ stockCode, companyName, industry, shortPct }) => ({
      productCode: stockCode,
      name: companyName,
      percentageShorted: shortPct,
      industry: industryLabel(industry),
    }));
}
