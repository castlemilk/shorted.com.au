import { KIND_ORDER, kindInfo } from "~/@/lib/ownership/kinds";
import { REST, joinLinks, layoutFlow, type FlowLayout, type FlowLink, type FlowNode, type Ruler } from "./flow-layout";
import { FLOW_KINDS, isFlowKind } from "./ownership-flow";

/**
 * One company's register as a flow: each holder's stake from the type of holder, to the holder,
 * to what its latest notice says it did, to how old that notice is.
 */

/** Holders whose notices report each other's shares: the registry's groups (services/jobs/internal/jobs/ownership/registry.go). */
const GROUPS: Readonly<Record<string, string>> = { "first-sentier": "mufg", "morgan-stanley": "mufg" };
const DAY = 86_400_000;

export const MOVES = {
  added: "Added",
  cut: "Cut",
  passed: "Passed 5%",
  stated: "No change stated",
} as const;
export type Move = keyof typeof MOVES;
export const AGES = {
  quarter: "Last 3 months",
  year: "3 to 12 months ago",
  two: "1 to 2 years ago",
  older: "Over 2 years ago",
} as const;
export type Age = keyof typeof AGES;

/** A holder as the register's read gives it. */
export interface RegisterHolder {
  holderKey: string;
  holderName: string;
  institutionSlug: string;
  kind: string;
  form: string;
  votingPowerPct: number;
  previousPct: number;
  hasPrevious: boolean;
  eventDate: string;
  announcedOn: string;
}

export interface RegisterStake {
  key: string;
  slug: string;
  name: string;
  kind: string;
  pct: number;
  previous: number | null;
  move: Move;
  age: Age;
  announced: string;
  /** The holder whose figure already counts this interest. */
  countedWith: string | null;
}

export interface RegisterFlowData {
  code: string;
  company: string;
  asOf: string;
  /** The stakes' sum, each interest counted once. */
  total: number;
  /** By type, largest first; one that is counted with another follows it. */
  stakes: RegisterStake[];
}

const moveOf = ({ form, votingPowerPct, previousPct, hasPrevious }: RegisterHolder): Move => {
  if (form === "603") return "passed";
  if (!hasPrevious || votingPowerPct === previousPct) return "stated";
  return votingPowerPct > previousPct ? "added" : "cut";
};
const ageOf = (announced: string, asOf: string): Age => {
  const days = (Date.parse(asOf) - Date.parse(announced)) / DAY;
  return days <= 92 ? "quarter" : days <= 365 ? "year" : days <= 730 ? "two" : "older";
};
const rankOf = (kind: string) => {
  const at = (KIND_ORDER as readonly string[]).indexOf(kind);
  return at < 0 ? KIND_ORDER.length : at;
};
/** The investor before the bank that files for it, as the server ranks them (ownership.go, attributionOrder). */
const ATTRIBUTED = ["super_fund", "index_manager", "active_manager", "hedge_fund", "sovereign_public", "insurer", "private_equity", "corporate", "other", "bank_broker", "unclassified"];

/**
 * Whom each interest is counted for, as the server counts it for the register's sum
 * (countedHoldings in services/shorts/internal/services/shorts/ownership.go): a group counts its
 * largest figure, and two holders with one figure on one day are one interest.
 */
export function countOnce(holders: readonly RegisterHolder[]): Map<RegisterHolder, RegisterHolder> {
  const order = (kind: string) => (ATTRIBUTED.includes(kind) ? ATTRIBUTED.indexOf(kind) : ATTRIBUTED.length);
  const member = ({ institutionSlug }: RegisterHolder) => (GROUPS[institutionSlug] ? 0 : 1);
  const better = (a: RegisterHolder, b: RegisterHolder) =>
    b.votingPowerPct - a.votingPowerPct ||
    member(a) - member(b) ||
    order(a.kind) - order(b.kind) ||
    (a.holderKey < b.holderKey ? -1 : 1);
  const countedFor = new Map<RegisterHolder, RegisterHolder>();
  const once = (list: readonly RegisterHolder[], keyOf: (one: RegisterHolder) => string) => {
    const found = new Map<string, RegisterHolder>();
    for (const one of [...list].sort(better)) {
      const key = keyOf(one);
      const first = found.get(key);
      if (first) countedFor.set(one, first);
      else found.set(key, one);
    }
    return [...found.values()];
  };
  const families = once(holders, ({ institutionSlug: slug, holderKey }) => (slug ? `inst:${GROUPS[slug] ?? slug}` : `key:${holderKey}`));
  once(families, (one) => `${one.eventDate || one.announcedOn}|${Math.round(one.votingPowerPct * 10_000)}`);
  // What was counted with a holder that is itself counted with another goes to the last of them.
  for (const [one, first] of countedFor) {
    let last = first;
    while (countedFor.has(last)) last = countedFor.get(last)!;
    countedFor.set(one, last);
  }
  return countedFor;
}

/** Null with no holder to draw, or where the stakes do not add up to the register's own sum. */
export function registerFlow(
  code: string,
  company: string,
  holders: readonly RegisterHolder[],
  asOf: string,
  disclosedPct: number,
): RegisterFlowData | null {
  const current = holders.filter(({ votingPowerPct }) => votingPowerPct > 0);
  const countedFor = countOnce(current);
  const counted = current.filter((one) => !countedFor.has(one));
  const total = counted.reduce((sum, one) => sum + one.votingPowerPct, 0);
  // The page prints the server's sum beside the chart, and the two must never disagree.
  if (counted.length === 0 || Math.abs(total - disclosedPct) > 0.02) return null;
  const newest = asOf || current.reduce((last, { announcedOn }) => (announcedOn > last ? announcedOn : last), "");
  const stake = (one: RegisterHolder): RegisterStake => ({
    key: one.holderKey,
    slug: one.institutionSlug,
    name: one.holderName,
    kind: one.kind,
    pct: one.votingPowerPct,
    previous: one.hasPrevious ? one.previousPct : null,
    move: moveOf(one),
    age: ageOf(one.announcedOn, newest),
    announced: one.announcedOn,
    countedWith: countedFor.get(one)?.holderName ?? null,
  });
  return {
    code,
    company,
    asOf: newest,
    total,
    stakes: counted
      .sort((a, b) => rankOf(a.kind) - rankOf(b.kind) || b.votingPowerPct - a.votingPowerPct)
      .flatMap((one) => [stake(one), ...current.filter((other) => countedFor.get(other) === one).map(stake)]),
  };
}

export const REGISTER_COLUMNS = ["kind", "key", "move", "age"] as const;
export type RegisterColumn = (typeof REGISTER_COLUMNS)[number];
export const REGISTER_TITLES: Record<RegisterColumn, string> = {
  kind: "Type of holder",
  key: "Holder",
  move: "Latest move",
  age: "Age of that notice",
};
export type RegisterPicks = Partial<Record<RegisterColumn, string>>;
/** The colour of a type: the five the flow charts know, and grey for the rest. */
export const toneOf = (kind: string) => (isFlowKind(kind) ? kind : "other");
export const percent = (value: number) => `${value.toFixed(2)}%`;
/** The most holders with a box each. */
const MOST = 14;

export const isCounted = (stake: RegisterStake) => stake.countedWith === null;
export const stakesOf = ({ stakes }: RegisterFlowData, picks: RegisterPicks) =>
  stakes.filter((stake) => isCounted(stake) && REGISTER_COLUMNS.every((column) => picks[column] === undefined || stake[column] === picks[column]));
export const sumOf = (stakes: readonly RegisterStake[]) => stakes.reduce((sum, { pct }) => sum + pct, 0);
export const nameIn = ({ stakes }: RegisterFlowData, column: RegisterColumn, id: string) =>
  column === "kind" ? kindInfo(id).plural : column === "move" ? MOVES[id as Move] : column === "age" ? AGES[id as Age] : (stakes.find(({ key }) => key === id)?.name ?? id);

/** Chooses a name, or lets it go when it was the choice. What no longer goes with it is dropped. */
export function pickIn(data: RegisterFlowData, picks: RegisterPicks, column: RegisterColumn, id: string): RegisterPicks {
  if (picks[column] === id) return { ...picks, [column]: undefined };
  let next: RegisterPicks = { ...picks, [column]: id };
  for (const other of [...REGISTER_COLUMNS].reverse()) {
    if (stakesOf(data, next).length > 0) break;
    if (other !== column) next = { ...next, [other]: undefined };
  }
  return next;
}

export function drawRegister(
  data: RegisterFlowData,
  picks: RegisterPicks,
  { width, ruler, columns = REGISTER_COLUMNS }: { width: number; ruler: Ruler; columns?: readonly RegisterColumn[] },
): FlowLayout {
  const live = stakesOf(data, picks);
  const all = data.stakes.filter(isCounted);
  const small = new Set(
    all.length > MOST + 1 ? [...live].sort((a, b) => b.pct - a.pct).slice(MOST).map(({ key }) => key) : [],
  );
  const placeOf = (stake: RegisterStake, column: RegisterColumn) => (column === "key" && small.has(stake.key) ? REST : stake[column]);
  const pair = columns.length < REGISTER_COLUMNS.length;

  const nodesOf = (column: RegisterColumn, at: number): FlowNode[] => {
    const node = (id: string, name: string): FlowNode => {
      const members = live.filter((stake) => placeOf(stake, column) === id);
      const value = sumOf(members);
      const aside = members.length === 0;
      return { id, name, value, figure: aside ? "" : percent(value), count: members.length, aside, broken: column === "age" && (id === "two" || id === "older") };
    };
    if (column === "key") {
      const nodes = data.stakes.flatMap((stake): FlowNode[] => {
        if (small.has(stake.key)) return [];
        if (isCounted(stake)) return [node(stake.key, stake.name)];
        // Shown with its figure and no stream, beside the holder that counts it.
        const beside = live.some(({ name }) => name === stake.countedWith);
        return beside ? [{ id: stake.key, name: stake.name, figure: percent(stake.pct), value: stake.pct, count: 1, aside: true, broken: true }] : [];
      });
      if (small.size > 0) nodes.push(node(REST, `${small.size} smaller holders`));
      return pair && at > 0 ? nodes.filter(({ aside, broken }) => !aside || broken) : nodes;
    }
    const ids = column === "kind" ? [...new Set(all.map(({ kind }) => kind))] : Object.keys(column === "move" ? MOVES : AGES);
    // The types stay in their place, so that another can be chosen from here.
    return ids.map((id) => node(id, nameIn(data, column, id))).filter(({ aside }) => column === "kind" || !aside);
  };

  const links = live.flatMap((stake) =>
    columns.slice(1).map((column, gap): FlowLink => {
      const from = REGISTER_COLUMNS.indexOf(columns[gap]!);
      return {
        gap,
        from: placeOf(stake, columns[gap]!),
        to: placeOf(stake, column),
        kind: toneOf(stake.kind),
        shade: [from * 33, (from + 1) * 33],
        value: stake.pct,
      };
    }),
  );
  // One stake is not stretched to fill the page.
  const many = Math.min(8, live.length);
  return layoutFlow(columns.map(nodesOf), joinLinks(links), {
    width,
    ruler,
    kinds: [...FLOW_KINDS, "other"],
    pair,
    height: 14 + many * 68,
    spare: many * 22,
    widest: pair ? 260 : undefined,
  });
}
