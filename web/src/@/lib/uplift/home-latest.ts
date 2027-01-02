export type LatestKind = "News" | "Reports" | "Articles";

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
  /** What must be said beside it. */
  note?: string;
  priceSensitive?: boolean;
  /** One that the market-moves workflow posted. */
  move?: boolean;
  /** The company it is about. */
  code?: string;
}

/** A move, or what a company must tell the market, is news for this long. */
const URGENT_DAYS = 3;
/** And a shorted company's story for this long, before newer ones about anyone. */
const FRESH_DAYS = 4;
/** Places held for each kind: a normal day's news would push the site's own work out. */
const HELD: Record<LatestKind, number> = { News: 3, Reports: 1, Articles: 2 };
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

/**
 * The rows of the list, newest first: the site's own report and the news first, then its
 * articles. Where one kind has nothing, the others take its places.
 */
export function latestRows(
  items: readonly LatestItem[],
  ranked: ReadonlySet<string>,
  today: string,
  count: number,
): LatestItem[] {
  const sorted = [...items].sort(newestFirst);
  const of = (kind: LatestKind) => sorted.filter((item) => item.kind === kind);
  const placed = {
    Reports: of("Reports"),
    News: newsByPlace(of("News"), ranked, today),
    Articles: of("Articles"),
  };
  const kinds = ["Reports", "News", "Articles"] as const;
  return [
    ...kinds.flatMap((kind) => placed[kind].slice(0, HELD[kind])),
    ...(["News", "Articles", "Reports"] as const).flatMap((kind) => placed[kind].slice(HELD[kind])),
  ]
    .slice(0, count)
    .sort(newestFirst);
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
