/**
 * The stakes the ownership flow chart draws: what ten big institutions have declared, each one
 * from its type of holder through its industry to the company.
 */

/** The types of holder the chart follows, in the order it draws them. */
export const FLOW_KINDS = ["index_manager", "super_fund", "bank_broker", "active_manager", "hedge_fund"] as const;
export type FlowKind = (typeof FLOW_KINDS)[number];

const HOLDERS = 10;
/**
 * Mitsubishi UFJ files for Morgan Stanley's interests and First Sentier's as well as its own
 * (the registry's `mufg` group), so drawing it beside them would count those stakes twice.
 */
const FILES_FOR_OTHERS: ReadonlySet<string> = new Set(["mufg"]);

export interface FlowHolder {
  slug: string;
  name: string;
  kind: FlowKind;
}

/**
 * One stake as it travels: its holder, the company's code and name, its industry, the voting
 * power the notice states, its value in $M, and the day ASX released the notice.
 */
export type FlowStake = [
  holder: number,
  code: string,
  company: string,
  industry: number,
  pct: number | null,
  value: number,
  announced: string | null,
];

export interface OwnershipFlowData {
  /** The newest notice drawn. */
  asOf: string;
  /** The day of the closing prices the values use. */
  pricedOn: string;
  holders: FlowHolder[];
  industries: string[];
  stakes: FlowStake[];
  /** Stakes of these holders left out, because no current price is held for the company. */
  unpriced: number;
}

/** What a company is worth, and the shares that were counted for it. */
export interface Price {
  marketCap: number;
  shares: number;
}

interface Declared {
  stockCode: string;
  companyName: string;
  industry: string;
  votingPowerPct: number;
  votes: number;
  announcedOn: string;
}

export interface FlowInstitution {
  slug: string;
  name: string;
  kind: string;
  positions: readonly Declared[];
}

export const isFlowKind = (kind: string): kind is FlowKind => (FLOW_KINDS as readonly string[]).includes(kind);

/** The institutions worth reading: those of each type with the most current stakes. */
export function flowCandidates<T extends { slug: string; kind: string; substantialPositions: number }>(
  institutions: readonly T[],
  perKind = 8,
): T[] {
  return FLOW_KINDS.flatMap((kind) =>
    institutions
      .filter((one) => one.kind === kind && one.substantialPositions > 0 && !FILES_FOR_OTHERS.has(one.slug))
      .sort((a, b) => b.substantialPositions - a.substantialPositions || a.slug.localeCompare(b.slug))
      .slice(0, perKind),
  );
}

/**
 * A stake's value: the votes the notice counts, times today's price. An old percent of today's
 * market cap would be too high where a company has since issued shares for a merger.
 *
 * The votes are only used while they fit. Where they are now far more, or far fewer, of the
 * company than the notice said, its shares have been consolidated or split since, and the
 * percent is the better guide.
 */
export function stakeValue({ votingPowerPct, votes }: Pick<Declared, "votingPowerPct" | "votes">, price: Price): number {
  if (votes > 0 && price.shares > 0) {
    const now = (votes / price.shares) * 100;
    if (now <= votingPowerPct * 1.25 && now >= votingPowerPct * 0.25) return votes * (price.marketCap / price.shares);
  }
  return (votingPowerPct / 100) * price.marketCap;
}

const millions = (value: number) => Number((value / 1e6).toFixed(value < 1e8 ? 2 : 1));

/** The largest of each type, then the next largest of any, up to ten. Null with nothing to draw. */
export function ownershipFlow(
  institutions: readonly FlowInstitution[],
  prices: ReadonlyMap<string, Price>,
  pricedOn: string,
  shortIndustry: (industry: string) => string,
): OwnershipFlowData | null {
  const read = institutions
    .flatMap(({ slug, name, kind, positions }) => {
      if (!isFlowKind(kind)) return [];
      const stakes = positions.flatMap((one) => {
        const price = prices.get(one.stockCode);
        const value = price && price.marketCap > 0 ? millions(stakeValue(one, price)) : 0;
        return value > 0 ? [{ ...one, value }] : [];
      });
      const total = stakes.reduce((sum, { value }) => sum + value, 0);
      return stakes.length > 0 ? [{ slug, name, kind, stakes, total, unpriced: positions.length - stakes.length }] : [];
    })
    .sort((a, b) => b.total - a.total || a.slug.localeCompare(b.slug));
  const first = FLOW_KINDS.flatMap((kind) => read.find((one) => one.kind === kind) ?? []);
  const chosen = [...first, ...read.filter((one) => !first.includes(one))]
    .slice(0, HOLDERS)
    .sort((a, b) => FLOW_KINDS.indexOf(a.kind) - FLOW_KINDS.indexOf(b.kind) || b.total - a.total);
  if (chosen.length === 0) return null;

  const industries: string[] = [];
  const industryOf = (name: string) => {
    const at = industries.indexOf(name);
    return at < 0 ? industries.push(name) - 1 : at;
  };
  const stakes = chosen.flatMap(({ stakes: held }, holder) =>
    held.map(
      (one): FlowStake => [
        holder,
        one.stockCode,
        one.companyName || one.stockCode,
        industryOf(shortIndustry(one.industry)),
        one.votingPowerPct,
        one.value,
        one.announcedOn || null,
      ],
    ),
  );
  return {
    asOf: stakes.reduce((newest, [, , , , , , day]) => (day && day > newest ? day : newest), ""),
    pricedOn,
    holders: chosen.map(({ slug, name, kind }) => ({ slug, name, kind })),
    industries,
    stakes,
    unpriced: chosen.reduce((sum, one) => sum + one.unpriced, 0),
  };
}
