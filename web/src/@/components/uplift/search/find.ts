import { formatCompanyName } from "~/@/lib/company-name";
import type { PageMatch, RecentStock, StockMatch } from "./data";
import type { FindStart } from "./start";
import type { FindTheme } from "./themes";

/** A company as the search shows it, with as much as is known of it. */
export interface FindCompany {
  code: string;
  name: string;
  industry?: string;
  /** Percent of shares sold short. */
  pct?: number;
  /** Points over three months, as on the home page. */
  change?: number | null;
  /** Its place among the most shorted. */
  rank?: number;
}

export type FindItem =
  | { kind: "company"; company: FindCompany; show?: "change" | "move" }
  | { kind: "theme"; theme: FindTheme; top: number }
  | { kind: "page"; page: PageMatch }
  | { kind: "all"; term: string };

export interface FindGroup {
  title: string;
  items: FindItem[];
  /** Small ones side by side in place of a list. */
  chips?: boolean;
  /** The group that can be cleared. */
  recent?: boolean;
}

const COMPANIES = 6;
/** The themes offered before anything is typed. */
const FIRST_THEMES = ["uranium", "lithium", "rare-earths", "gold", "banks", "ai-data-centres"];

const startsWord = (text: string, typed: string) => ` ${text.toLowerCase()}`.includes(` ${typed}`);

/** Everything known of a company, from wherever it was found. */
function company(stock: RecentStock & Partial<StockMatch>, start: FindStart): FindCompany {
  const { productCode: code, name, percentageShorted, industry } = stock;
  const row = start.ranked.find((one) => one.code === code);
  const pct = row?.pct ?? (percentageShorted !== undefined && percentageShorted > 0 ? percentageShorted : undefined);
  return {
    code,
    name: formatCompanyName(name, code) || code,
    ...(industry ? { industry } : {}),
    ...(pct !== undefined ? { pct } : {}),
    ...(row ? { rank: row.rank, change: row.change } : {}),
  };
}

/** How many of a theme's companies are among the twenty most shorted. */
const inTop = ({ codes }: FindTheme, { ranked }: FindStart) =>
  ranked.slice(0, 20).filter(({ code }) => codes.includes(code)).length;
const themeItem = (theme: FindTheme, start: FindStart): FindItem => ({ kind: "theme", theme, top: inTop(theme, start) });

/** A theme's companies, the most shorted first. */
export function themeCompanies({ codes }: FindTheme, start: FindStart, most: number): FindCompany[] {
  return start.ranked
    .filter(({ code }) => codes.includes(code))
    .slice(0, most)
    .map(({ code, name }) => company({ productCode: code, name }, start));
}

/**
 * The companies for what is typed. Until the service answers, those already here that fit: the
 * last answer's and the most shorted hundred.
 */
export function companiesFor(
  term: string,
  found: { stocks: readonly StockMatch[]; current: boolean },
  start: FindStart,
): FindCompany[] {
  if (found.current) return found.stocks.map((stock) => company(stock, start)).slice(0, COMPANIES);
  const typed = term.toLowerCase();
  const fits = ({ code, name }: FindCompany) => code.toLowerCase().startsWith(typed) || startsWord(name, typed);
  const here = new Map<string, FindCompany>();
  for (const stock of [...found.stocks, ...start.ranked.map(({ code, name }) => ({ productCode: code, name }))]) {
    if (!here.has(stock.productCode)) here.set(stock.productCode, company(stock, start));
  }
  const exact = (one: FindCompany) => Number(one.code.toLowerCase() === typed);
  return [...here.values()]
    .filter(fits)
    .sort((a, b) => exact(b) - exact(a) || (b.pct ?? 0) - (a.pct ?? 0))
    .slice(0, COMPANIES);
}

/** What is offered before anything is typed. */
export function startGroups({
  start,
  recent,
  mine,
  pages,
}: {
  start: FindStart;
  recent: readonly RecentStock[];
  /** A member's own stocks. */
  mine: readonly (RecentStock & Partial<StockMatch>)[];
  pages: readonly PageMatch[];
}): FindGroup[] {
  const groups: FindGroup[] = [];
  const shown = new Set<string>();
  const add = (title: string, companies: FindCompany[], show?: "change" | "move", more?: Partial<FindGroup>) => {
    companies.forEach(({ code }) => shown.add(code));
    if (companies.length === 0) return;
    groups.push({ title, items: companies.map((one) => ({ kind: "company", company: one, ...(show ? { show } : {}) })), ...more });
  };
  add("Your stocks, over three months", mine.slice(0, 5).map((stock) => company(stock, start)), "change");
  const themes = FIRST_THEMES.flatMap((slug) => start.themes.find((theme) => theme.slug === slug) ?? []);
  if (themes.length > 0) {
    groups.push({ title: "Industries", chips: true, items: themes.map((theme) => themeItem(theme, start)) });
  }
  add(
    "You looked at",
    recent.filter(({ productCode }) => !shown.has(productCode)).map((stock) => company(stock, start)),
    undefined,
    { recent: true },
  );
  if (mine.length === 0) {
    const moved = start.ranked
      .filter(({ code, change }) => change !== null && Math.abs(change) >= 0.5 && !shown.has(code))
      .sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!))
      .slice(0, 2);
    add("Moved most in three months", moved.map(({ code, name }) => company({ productCode: code, name }, start)), "move");
  }
  groups.push({ title: "Go to", chips: true, items: pages.map((page) => ({ kind: "page", page })) });
  return groups;
}

/** What is found for a term: an industry by its name, companies, the first one's industry, pages. */
export function termGroups({
  term,
  companies,
  start,
  pages,
  waiting,
}: {
  term: string;
  companies: readonly FindCompany[];
  start: FindStart;
  pages: readonly PageMatch[];
  /** No company is here yet, and the service may still have one. */
  waiting: boolean;
}): FindGroup[] {
  const typed = term.toLowerCase();
  const groups: FindGroup[] = [];
  const items = (list: readonly FindCompany[]): FindItem[] => list.map((one) => ({ kind: "company", company: one }));
  const named = typed.length > 2 ? start.themes.find(({ name }) => startsWord(name, typed)) : undefined;
  // A code is a company's before it is the start of an industry's name.
  const exact = companies.some(({ code }) => code.toLowerCase() === typed);

  if (named && !exact) {
    const within = themeCompanies(named, start, 4);
    const codes = new Set(within.map(({ code }) => code));
    groups.push({ title: "Industry", items: [themeItem(named, start)] });
    if (within.length > 0) groups.push({ title: `Most shorted in ${named.name.toLowerCase()}`, items: items(within) });
    const others = companies.filter(({ code }) => !codes.has(code)).slice(0, 4);
    if (others.length > 0) groups.push({ title: "Companies", items: items(others) });
  } else {
    if (companies.length > 0) groups.push({ title: "Companies", items: items(companies) });
    const own = companies[0] && start.themes.find(({ codes }) => codes.includes(companies[0]!.code));
    const theme = own ?? named;
    if (theme) groups.push({ title: "Industry", items: [themeItem(theme, start)] });
  }
  if (pages.length > 0) groups.push({ title: "Pages", items: pages.map((page) => ({ kind: "page", page })) });
  if (!waiting) groups.push({ title: "More", items: [{ kind: "all", term }] });
  return groups;
}

export function itemHref(item: FindItem, member: boolean): string {
  switch (item.kind) {
    case "company":
      return `/shorts/${encodeURIComponent(item.company.code)}`;
    case "theme":
      return `/themes/${item.theme.slug}`;
    case "all":
      return `/search?q=${encodeURIComponent(item.term)}`;
    case "page":
      return item.page.requiresAuth && !member
        ? `/signin?callbackUrl=${encodeURIComponent(item.page.href)}`
        : item.page.href;
  }
}

const WORDS = ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
/** "Six of the 20 most shorted", or nothing where none is, or where the ranking did not come. */
export const topSentence = (top: number): string => (top > 0 ? `${WORDS[top] ?? top} of the 20 most shorted` : "");
