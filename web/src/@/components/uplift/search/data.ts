import { industryLabel } from "~/@/lib/industry-placeholder";
import type { IconName } from "../icons";
import { MENUS, NAV_LINKS, type NavLink } from "../navigation";

export interface StockMatch {
  productCode: string;
  name: string;
  percentageShorted?: number;
  industry?: string;
}

/** The stocks for a term, best first. Throws when the service does not answer. */
export async function findStocks(term: string, signal: AbortSignal): Promise<StockMatch[]> {
  // A relative address, so the request goes through the site's own rewrite.
  const response = await fetch("/shorts.v1alpha1.ShortedStocksService/SearchStocks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: term, limit: 7, includeDetails: false }),
    signal,
  });
  if (!response.ok) throw new Error(`Search answered ${response.status}`);
  const { stocks = [] } = (await response.json()) as { stocks?: StockMatch[] };
  const code = term.toUpperCase();
  // The code as typed is the answer, wherever the service ranked it.
  return stocks
    .map((stock) => ({ ...stock, industry: industryLabel(stock.industry) }))
    .sort((a, b) => Number(b.productCode === code) - Number(a.productCode === code));
}

export interface PageMatch extends NavLink {
  icon: IconName;
  desc?: string;
}

/** Every page in the header's menus, each once. */
export const PAGES: readonly PageMatch[] = [
  ...MENUS.flatMap((menu) => [
    ...menu.items.map(({ label, href, icon, desc, requiresAuth }) => ({
      label,
      href,
      icon,
      desc,
      requiresAuth,
    })),
    ...menu.more.map((link) => ({ ...link, icon: "arrow-up-right" as const })),
  ]),
  ...NAV_LINKS.map((link) => ({ ...link, icon: "learn" as const })),
];

/** Shown before anything is typed. */
export const START_PAGES: readonly PageMatch[] = ["/top", "/screener", "/market", "/alerts"].map(
  (href) => PAGES.find((page) => page.href === href)!,
);

/** Pages whose name holds a word that starts with each word typed. */
export function findPages(term: string, pages: readonly PageMatch[] = PAGES): PageMatch[] {
  const typed = term.toLowerCase().split(/\s+/).filter(Boolean);
  if (term.trim().length < 2) return [];
  return pages
    .filter(({ label }) => {
      const words = label.toLowerCase().split(/\s+/);
      return typed.every((part) => words.some((word) => word.startsWith(part)));
    })
    .slice(0, 3);
}

const RECENT_KEY = "shorted:recent-stocks";
const RECENT_MAX = 5;

export type RecentStock = Pick<StockMatch, "productCode" | "name">;

/** The stocks last opened from the search. Kept in this browser only. */
export function readRecent(): RecentStock[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(kept)) return [];
    return (kept as Partial<RecentStock>[])
      .filter(
        (stock): stock is RecentStock =>
          typeof stock?.productCode === "string" &&
          /^[A-Z0-9]{1,6}$/.test(stock.productCode) &&
          typeof stock.name === "string",
      )
      .slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

export function keepRecent({ productCode, name }: RecentStock): void {
  try {
    const rest = readRecent().filter((stock) => stock.productCode !== productCode);
    window.localStorage.setItem(
      RECENT_KEY,
      JSON.stringify([{ productCode, name }, ...rest].slice(0, RECENT_MAX)),
    );
  } catch {
    // Storage is blocked: the search works without it.
  }
}

export function clearRecent(): void {
  try {
    window.localStorage.removeItem(RECENT_KEY);
  } catch {
    // As above.
  }
}

/** `text` cut around the first place that `term` appears, for marking it. */
export function splitMatch(text: string, term: string): [string, string, string] {
  const from = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  if (from < 0) return [text, "", ""];
  return [
    text.slice(0, from),
    text.slice(from, from + term.length),
    text.slice(from + term.length),
  ];
}
