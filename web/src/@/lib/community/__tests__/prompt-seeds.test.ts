import { buildCommunityPromptSeeds } from "../prompt-seeds";

describe("buildCommunityPromptSeeds", () => {
  it("generates bear and crowded-register prompts when short interest surges above 8%", () => {
    const seeds = buildCommunityPromptSeeds({
      stockCode: "BOE",
      companyName: "Boss Energy",
      percentageShorted: 13.5,
      change30d: 2.4,
      peakPct: 14.0,
      daysToCover: 6.2,
    });

    expect(seeds.map((s) => s.id)).toEqual([
      "shorts-building",
      "crowded-register",
      "near-peak",
    ]);
    expect(seeds[0]!.type).toBe("bear");
    expect(seeds[1]!.body).toContain("6.2 days to cover");
  });

  it("generates a short-covering prompt on large 30d declines", () => {
    const seeds = buildCommunityPromptSeeds({
      stockCode: "PLS",
      companyName: "Pilbara Minerals",
      percentageShorted: 6.0,
      change30d: -2.1,
    });

    expect(seeds[0]!.id).toBe("shorts-covering");
    expect(seeds[0]!.type).toBe("catalyst");
    expect(seeds.length).toBeGreaterThanOrEqual(2);
  });
});
