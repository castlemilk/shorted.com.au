import { useEffect, useState } from "react";
import type { RecentStock, StockMatch } from "./data";
import type { FindStart } from "./start";

type Mine = RecentStock & Partial<StockMatch>;
const SHOWN = 5;

/**
 * A member's own stocks by name. The ones among the most shorted hundred are here already; the
 * others are asked for together.
 */
export function useMine(codes: readonly string[] | null, start: FindStart, open: boolean): Mine[] {
  const [others, setOthers] = useState<Record<string, Mine>>({});
  const mine = (codes ?? []).slice(0, SHOWN);
  const here = (code: string) => start.ranked.find((row) => row.code === code);
  const missing = mine.filter((code) => !here(code) && !others[code]).join(",");
  const ready = start.themes.length > 0 || start.ranked.length > 0;

  useEffect(() => {
    if (!open || !ready || !missing) return;
    let current = true;
    const asked = missing.split(",");
    // By its code alone when nothing more comes.
    const keep = (found: readonly Mine[]) =>
      current &&
      setOthers((now) => ({
        ...now,
        ...Object.fromEntries(asked.map((code) => [code, { productCode: code, name: code }])),
        ...Object.fromEntries(found.map((stock) => [stock.productCode, stock])),
      }));
    import("./named")
      .then(({ namedStocks }) => namedStocks(asked))
      .then(keep)
      .catch(() => keep([]));
    return () => {
      current = false;
    };
  }, [open, ready, missing]);

  return mine.map((code) => {
    const row = here(code);
    return row ? { productCode: code, name: row.name } : (others[code] ?? { productCode: code, name: code });
  });
}
