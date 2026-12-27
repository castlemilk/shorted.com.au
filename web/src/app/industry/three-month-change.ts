import { getTopShortsByCodes } from "~/app/actions/getTopShorts";
import { periodChange } from "~/@/lib/shorts-calculations";

/**
 * The same stocks with the company's name and its change over three months, which the treemap does
 * not carry. A stock whose figures did not load keeps its code as the name and no change: never a
 * zero, which would say that nothing moved.
 */
export async function withThreeMonthChange<T extends { code: string; name: string }>(
  stocks: T[],
): Promise<Array<T & { change?: number }>> {
  const read = await getTopShortsByCodes("3m", stocks.map(({ code }) => code));
  const byCode = new Map(read?.timeSeries.map((series) => [series.productCode, series]));
  return stocks.map((stock) => {
    const series = byCode.get(stock.code);
    if (!series) return stock;
    const points = series.points ?? [];
    return {
      ...stock,
      name: series.name?.trim() || stock.name,
      ...(points.length > 1 && {
        change: periodChange(points, series.latestShortPosition),
      }),
    };
  });
}
