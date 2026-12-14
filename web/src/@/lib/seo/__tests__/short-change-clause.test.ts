import {
  thirtyDayChange,
  thirtyDayChangeClause,
} from "~/@/lib/seo/short-change-clause";

const series = (spec: Array<[string, number]>) =>
  spec.map(([date, pct]) => ({ date, pct }));

describe("thirtyDayChange", () => {
  it("takes the last report on or before 30 days ago", () => {
    const points = series([
      ["2026-08-28", 9.63],
      ["2026-08-31", 9.81],
      ["2026-09-01", 9.94],
      ["2026-09-30", 13.58],
    ]);
    // 30 days before 30 Sep is 31 Aug: that report, not 1 Sep's.
    expect(thirtyDayChange(points, "BHP")).toBeCloseTo(13.58 - 9.81, 6);
  });

  it("is null when the record does not reach back 30 days", () => {
    expect(thirtyDayChange(series([["2026-09-20", 1], ["2026-09-30", 2]]), "BHP")).toBeNull();
    expect(thirtyDayChange(series([["2026-09-30", 2]]), "BHP")).toBeNull();
    expect(thirtyDayChange([], "BHP")).toBeNull();
  });
});

describe("thirtyDayChangeClause", () => {
  it("omits ZIP comparisons over the consolidation", () => {
    expect(thirtyDayChangeClause(series([["2026-11-02", 13.22], ["2026-12-07", 13.03]]), "ZIP")).toBe("");
  });
  const base: Array<[string, number]> = [["2026-08-30", 10]];

  it("phrases a rise and a fall to two decimals, in points", () => {
    expect(thirtyDayChangeClause(series([...base, ["2026-09-30", 10.643]]), "BHP")).toBe(
      ", up 0.64 percentage points in 30 days",
    );
    expect(thirtyDayChangeClause(series([...base, ["2026-09-30", 8.8]]), "BHP")).toBe(
      ", down 1.20 percentage points in 30 days",
    );
  });

  it("keeps small moves and omits missing or non-comparable changes", () => {
    expect(thirtyDayChangeClause(series([...base, ["2026-09-30", 10.04]]), "BHP")).toBe(
      ", up 0.04 percentage points in 30 days",
    );
    expect(thirtyDayChangeClause(series([["2026-09-30", 10]]), "BHP")).toBe("");
  });
});
