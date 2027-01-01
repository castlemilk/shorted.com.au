import type { HomePicture } from "./home-pictures";

export const LATEST_KINDS = ["News", "Reports", "Articles"] as const;
export type LatestKind = (typeof LATEST_KINDS)[number];

/** One line of the home page's list: a news story, a report or an article. */
export interface LatestItem {
  key: string;
  kind: LatestKind;
  /** The day it came out, or that a report describes: YYYY-MM-DD. */
  day: string;
  title: string;
  href: string;
  /** On another site, which opens in a tab of its own. */
  external?: boolean;
  /** What it is and who it is from. */
  from: string;
  priceSensitive?: boolean;
  /** One that the market-moves workflow posted. */
  move?: boolean;
  /** The company it is about. */
  code?: string;
  /** The landscape of that company's industry. */
  picture?: HomePicture;
  /** The article's own picture. */
  image?: string;
}
/** With `mixed`, whether it stands in the list of everything, as first drawn. */
export type LatestRow = LatestItem & { mixed: boolean };

/** A move, or what a company must tell the market, is news for this long. */
const URGENT_DAYS = 3;
/** And a shorted company's story for this long, before newer ones about anyone. */
const FRESH_DAYS = 4;
/** In the list of everything. Places held, or a normal day's news would push the site's own work out. */
const MIX: Record<LatestKind, number> = { News: 3, Reports: 1, Articles: 2 };
/** Of one kind, when only that kind is asked for. */
const MOST: Record<LatestKind, number> = { News: 6, Reports: 4, Articles: 3 };
const ON_ONE_DAY: readonly LatestKind[] = ["News", "Articles", "Reports"];

const newestFirst = (a: LatestItem, b: LatestItem) =>
  b.day.localeCompare(a.day) || ON_ONE_DAY.indexOf(a.kind) - ON_ONE_DAY.indexOf(b.kind);
const ageAt = (today: string, day: string) => (Date.parse(today) - Date.parse(day)) / 86_400_000;

/** One story for each company: the first of a list. */
function onePerCompany(items: readonly LatestItem[]): LatestItem[] {
  const told = new Set<string>();
  return items.filter((item) => {
    const about = item.code ?? item.title;
    if (told.has(about)) return false;
    told.add(about);
    return true;
  });
}

/**
 * The news in the order it earns a place: the newest market move and the newest price sensitive
 * item, while they are new, then fresh stories of companies the page ranks, then the rest.
 */
function newsByPlace(news: LatestItem[], ranked: ReadonlySet<string>, today: string): LatestItem[] {
  const within = (days: number) => (item: LatestItem) => ageAt(today, item.day) <= days;
  const urgent = news.filter(within(URGENT_DAYS));
  const first = [urgent.find((item) => item.move), urgent.find((item) => item.priceSensitive)];
  const shorted = news
    .filter(within(FRESH_DAYS))
    .filter(({ code, move }) => !move && code && ranked.has(code));
  const rest = news.filter(({ move }) => !move);
  return onePerCompany([...first.filter((item): item is LatestItem => item !== undefined), ...shorted, ...rest]);
}

/** Every row the list can show, newest first. The page draws them all; its buttons hide some. */
export function latestRows(
  items: readonly LatestItem[],
  ranked: ReadonlySet<string>,
  today: string,
): LatestRow[] {
  const sorted = [...items].sort(newestFirst);
  const of = (kind: LatestKind) => sorted.filter((item) => item.kind === kind);
  const picked: Record<LatestKind, LatestItem[]> = {
    News: newsByPlace(of("News"), ranked, today).slice(0, MOST.News),
    Reports: of("Reports").slice(0, MOST.Reports),
    Articles: of("Articles").slice(0, MOST.Articles),
  };
  const mixed = new Set(LATEST_KINDS.flatMap((kind) => picked[kind].slice(0, MIX[kind])));
  const moves = sorted.filter((item) => item.move && !picked.News.includes(item));
  return [...LATEST_KINDS.flatMap((kind) => picked[kind]), ...moves]
    .sort(newestFirst)
    .map((item) => ({ ...item, mixed: mixed.has(item) }));
}

/** A publisher's headline without what the row already says: the code, and who published it. */
export function cleanHeadline(headline: string, source: string): string {
  const plain = headline
    .replace(/\s*\((?:ASX|NASDAQ|NYSE)\s*:\s*[A-Z0-9]{2,6}\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const end = source && new RegExp(`\\s+[-–—|]\\s+${source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*$`, "i");
  return (end && plain.replace(end, "")) || plain;
}

/** An ASX title names no company: "Bannerman Energy: change in substantial holding". */
export function asxHeadline(title: string, company: string | undefined): string {
  if (!company || title.toLowerCase().includes(company.toLowerCase())) return title;
  // "Change in substantial holding" goes on in small letters; "FY27 guidance" and "Quarterly
  // Activities Report" as they are.
  return `${company}: ${/^[A-Z][a-z]+\b(?!.*\s[A-Z][a-z])/.test(title) ? title[0]!.toLowerCase() + title.slice(1) : title}`;
}
