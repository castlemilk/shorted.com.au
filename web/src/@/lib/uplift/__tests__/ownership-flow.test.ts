import { flowCandidates, ownershipFlow, stakeValue, type FlowInstitution } from "../ownership-flow";

const price = { marketCap: 10_000_000_000, shares: 2_000_000_000 };
const position = (stockCode: string, votingPowerPct: number, votes = 0, announcedOn = "2026-11-30") => ({
  stockCode,
  companyName: `${stockCode} Limited`,
  industry: "Materials",
  votingPowerPct,
  votes,
  announcedOn,
});
const one = (slug: string, kind: string, positions: FlowInstitution["positions"]): FlowInstitution => ({ slug, name: slug, kind, positions });
const prices = new Map([["AAA", price], ["BBB", price]]);
const flow = (institutions: FlowInstitution[]) => ownershipFlow(institutions, prices, "2026-12-31", (name) => name);

describe("a stake's value", () => {
  it("is the notice's votes at today's price, so a merger since does not inflate it", () => {
    // 16% of 1.2 billion shares then is 9.6% of 2 billion now.
    expect(stakeValue({ votingPowerPct: 16, votes: 192_000_000 }, price)).toBe(960_000_000);
  });
  it("falls back to the percent when the votes are not stated, or no longer fit the share count", () => {
    expect(stakeValue({ votingPowerPct: 16, votes: 0 }, price)).toBe(1_600_000_000);
    // Shares consolidated forty to one since the notice.
    expect(stakeValue({ votingPowerPct: 16, votes: 12_800_000_000 }, price)).toBe(1_600_000_000);
    // Split ten for one since.
    expect(stakeValue({ votingPowerPct: 16, votes: 32_000_000 }, price)).toBe(1_600_000_000);
  });
});

it("reads the institutions of each type with the most stakes, never one that files for others", () => {
  const institutions = [
    { slug: "mufg", kind: "bank_broker", substantialPositions: 99 },
    { slug: "ubs", kind: "bank_broker", substantialPositions: 37 },
    { slug: "citigroup", kind: "bank_broker", substantialPositions: 24 },
    { slug: "a-family", kind: "corporate", substantialPositions: 50 },
    { slug: "l1", kind: "hedge_fund", substantialPositions: 0 },
  ];
  expect(flowCandidates(institutions).map(({ slug }) => slug)).toEqual(["ubs", "citigroup"]);
  expect(flowCandidates(institutions, 1)).toHaveLength(1);
});

it("takes the largest of each type, then the next largest, ten in all", () => {
  const index = Array.from({ length: 12 }, (_, i) => one(`index-${i}`, "index_manager", [position("AAA", 20 - i)]));
  const data = flow([...index, one("hedge", "hedge_fund", [position("BBB", 5)])])!;
  expect(data.holders).toHaveLength(10);
  expect(data.holders.at(-1)).toMatchObject({ slug: "hedge", kind: "hedge_fund" });
  expect(data.holders[0]!.slug).toBe("index-0");
});

it("leaves out a company with no current price, and says how many", () => {
  const data = flow([one("super", "super_fund", [position("AAA", 5), position("GONE", 9), position("BBB", 6, 0, "2026-12-01")])])!;
  expect(data.stakes.map(([, code]) => code)).toEqual(["AAA", "BBB"]);
  expect([data.unpriced, data.asOf]).toEqual([1, "2026-12-01"]);
});

it("is nothing when no one has a stake to draw", () => {
  expect(flow([])).toBeNull();
  expect(flow([one("super", "super_fund", [position("GONE", 9)])])).toBeNull();
});
