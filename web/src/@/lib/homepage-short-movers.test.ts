import { homepageShortMovers } from "./homepage-short-movers";

function series(
  productCode: string,
  first: unknown,
  last: unknown,
  firstPosition = 5.5,
  latestShortPosition = 13.03,
) {
  return {
    productCode,
    latestShortPosition,
    points: [
      { timestamp: first, shortPosition: firstPosition },
      { timestamp: last, shortPosition: latestShortPosition },
    ],
  };
}

describe("homepage short movers", () => {
  test("keeps the reported ZIP figure but withholds rankings across the code transition", () => {
    const actual = homepageShortMovers([
      series("ZIP", "2026-11-30T00:00:00Z", "2026-12-07T00:00:00Z"),
      series("ZIPDC", "2026-11-27T00:00:00Z", "2026-12-01T00:00:00Z", 10.95, 5.51),
      series("WTC", "2026-11-30T00:00:00Z", "2026-12-07T00:00:00Z", 11.01, 16.38),
    ]);
    expect(actual.uncompared).toEqual([
      { code: "ZIP", name: "ZIP", percent: 13.03, reason: "consolidation" },
      { code: "ZIPDC", name: "ZIPDC", percent: 5.51, reason: "consolidation" },
    ]);
    expect(actual.comparable.map((stock) => stock.code)).toEqual(["WTC"]);
    expect(actual.comparable[0]?.change).toBeCloseTo(5.37);
  });

  test("uses Sydney dates for protobuf and JSON timestamps and resumes comparisons on normal ZIP dates", () => {
    const crossing = { seconds: BigInt(Date.parse("2026-11-22T13:00:00Z") / 1000) };
    expect(
      homepageShortMovers([series("ZIP", "2026-11-20T00:00:00Z", crossing)])
        .uncompared[0]?.reason,
    ).toBe("consolidation");
    expect(
      homepageShortMovers([
        series("ZIP", "2026-12-01T13:00:00Z", "2026-12-07T00:00:00Z"),
        series("ZIP", "2026-11-19T00:00:00Z", "2026-11-20T00:00:00Z"),
      ]).comparable,
    ).toHaveLength(2);
  });

  test("does not invent ZIP continuity from missing, equal or reversed endpoint dates", () => {
    for (const [first, last] of [
      [undefined, "2026-12-07"],
      ["bad", "2026-12-07"],
      ["2026-12-07", "2026-12-07"],
      ["2026-12-08", "2026-12-07"],
    ]) {
      expect(homepageShortMovers([series("ZIP", first, last)]).uncompared[0])
        .toMatchObject({ percent: 13.03, reason: "missing-dates" });
    }
  });
});
