/** One box of an industry map: the root, an industry, or a stock with its size. */
export interface TreemapNode {
  id: string;
  parent?: string;
  size?: number;
  industry?: string;
}

const UNSORTED = "Other";

/** What a stock's figure is on a map of changes, for its name and its card. */
export const CHANGE_MEASURE = "Change in short interest";

/**
 * The boxes of an industry map, each with its parent. d3 throws when a stock names an industry
 * that has no box or no industry at all, and that took the whole home page with it: so the
 * industries are the listed ones and any that only a stock names.
 */
export function industryTree(
  industries: readonly string[],
  stocks: ReadonlyArray<{ productCode: string; industry: string; shortPosition: number }>,
): TreemapNode[] {
  const of = (stock: { industry: string }) => stock.industry || UNSORTED;
  const boxes = new Set([...industries.filter(Boolean), ...stocks.map(of)]);
  return [
    { id: "root" },
    ...[...boxes].map((id) => ({ id, parent: "root" })),
    ...stocks.map((stock) => ({
      id: stock.productCode,
      parent: of(stock),
      // A fall has no area. A box below nothing pushes its neighbours out of the map.
      size: Math.max(0, stock.shortPosition),
      industry: of(stock),
    })),
  ];
}
