"use client";

import { useQuery } from "@tanstack/react-query";
import { findStocks } from "../search/data";
import { watchedStock } from "./watched-stock";
import type { Watched } from "./use-alert-setup";

/** The page asks the search for names, one stock at a time, so a long list shows some codes. */
const NAMED = 12;

/** Stocks by their codes, as the search knows them. One that it does not answer is left out. */
export function useStocks(codes: readonly string[]): readonly Watched[] {
  const wanted = [...new Set(codes)].slice(0, NAMED);
  const { data } = useQuery({
    queryKey: ["alert-stocks", ...wanted],
    enabled: wanted.length > 0,
    staleTime: 30 * 60 * 1000,
    queryFn: async ({ signal }) => {
      const found = await Promise.all(
        wanted.map((code) =>
          findStocks(code, signal)
            .then((stocks) => stocks.find(({ productCode }) => productCode === code))
            .catch(() => undefined),
        ),
      );
      return found.flatMap((stock) => (stock ? [watchedStock(stock)] : []));
    },
  });
  return data ?? [];
}
