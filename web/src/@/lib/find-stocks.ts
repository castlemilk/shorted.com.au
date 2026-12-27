import type { Stock } from "~/gen/stocks/v1alpha1/stocks_pb";

/**
 * The stocks that match, or a rejection when the search failed. The search service
 * loads with the first search: it adds 36 kB to a page that has a search box.
 */
export async function findStocks(text: string, limit: number): Promise<Stock[]> {
  const { searchStocksClient } = await import("~/app/actions/searchStocks");
  const answer = await searchStocksClient(text, limit);
  // It answers with nothing when it fails, which must not read as "no such stock".
  if (!answer) throw new Error("The stock search did not answer");
  return answer.stocks;
}

const CODE = /^[A-Z0-9]{3,4}$/;

/**
 * The code that Enter adds: the code typed in full, else the first match. Old
 * matches do not count, since they answer an earlier text.
 */
export function codeToAdd(
  typed: string,
  matches: readonly { productCode: string }[],
  answered: boolean,
): string | undefined {
  const text = typed.trim().toUpperCase();
  if (answered && !matches.some(({ productCode }) => productCode === text) && matches[0])
    return matches[0].productCode;
  return CODE.test(text) ? text : undefined;
}
