import {
  biggestMoves,
  rowsOfRanking,
  seriesDates,
  toHomeRow,
  toHomeStock,
  type RawSeries,
} from "../home-shorts";

const at = (date: string, pct: number, issued = 1000) => ({
  timestamp: `${date}T00:00:00Z`,
  shortPosition: pct,
  totalProductInIssue: issued,
});
const raw = (points: RawSeries["points"], extra: Partial<RawSeries> = {}): RawSeries => ({
  productCode: "BHP",
  name: "BHP GROUP LIMITED",
  latestShortPosition: 5.123,
  points,
  ...extra,
});

describe("toHomeRow", () => {
  it("packs a series and unpacks the same dates", () => {
    const row = toHomeRow(raw([at("2026-10-01", 4), at("2026-10-02", 4.456), at("2026-10-08", 5.123)]), 3, "Materials");
    expect(row).toMatchObject({
      rank: 3,
      code: "BHP",
      name: "BHP Group",
      pct: 5.12,
      change: 1.12,
      industry: "Materials",
      high: 5.12,
      low: 4,
      series: { start: "2026-10-01", days: [0, 1, 7], values: [4, 4.46, 5.12] },
    });
    expect(seriesDates(row.series)).toEqual(["2026-10-01", "2026-10-02", "2026-10-08"]);
  });

  it("reads the report's own day from either transport, across the clocks changing", () => {
    const seconds = (iso: string) => ({ seconds: BigInt(Date.parse(iso) / 1000), nanos: 0 });
    const row = toHomeRow(
      raw([
        { timestamp: seconds("2026-09-30T14:00:00Z"), shortPosition: 1 }, // midnight in Sydney, AEST
        { timestamp: seconds("2026-10-08T13:00:00Z"), shortPosition: 2 }, // midnight, AEDT
        { timestamp: seconds("2026-10-10T00:00:00Z"), shortPosition: 3 }, // midnight, UTC
      ]),
      1,
    );
    expect(seriesDates(row.series)).toEqual(["2026-10-01", "2026-10-09", "2026-10-10"]);
  });

  it("orders points and drops any it cannot date or read", () => {
    const row = toHomeRow(
      raw([at("2026-10-02", 2), { timestamp: null, shortPosition: 9 }, { timestamp: "2026-10-03" }, at("2026-10-01", 1)]),
      1,
    );
    expect(row.series.values).toEqual([1, 2]);
  });

  it("gives no change, and says why, when the two ends cannot be compared", () => {
    expect(toHomeRow(raw([at("2026-10-01", 4)]), 1)).toMatchObject({ change: null, note: "No earlier report" });
    expect(toHomeRow(raw([]), 1)).toMatchObject({ change: null, pct: 5.12, high: 5.12 });
    expect(
      toHomeRow(raw([at("2026-10-01", 8, 1000), at("2026-11-26", 5, 1680)]), 1),
    ).toMatchObject({ change: null, note: "Shares on issue changed" });
    expect(
      toHomeRow(raw([at("2026-11-20", 4), at("2026-12-11", 5)], { productCode: "ZIP", name: "ZIP CO" }), 1),
    ).toMatchObject({ change: null, note: "Share consolidation" });
  });

  it("still compares across the small register changes most companies have", () => {
    expect(toHomeRow(raw([at("2026-10-01", 4, 1000), at("2026-10-08", 5, 1010)]), 1).change).toBe(1);
  });

  it("leaves the history out of the light row", () => {
    const row = toHomeRow(raw([at("2026-10-01", 4), at("2026-10-08", 5)]), 1);
    expect(Object.keys(toHomeStock(row)).sort()).toEqual(["change", "code", "name", "pct", "rank"]);
  });
});

describe("biggestMoves", () => {
  const row = (code: string, change: number | null) => ({ ...toHomeRow(raw([], { productCode: code }), 1), change });

  it("splits rises from falls, largest first, and leaves out what did not move", () => {
    const { rose, fell } = biggestMoves(
      [row("AAA", 1), row("BBB", -3), row("CCC", 0.004), row("DDD", null), row("EEE", 2), row("FFF", -1)],
      2,
    );
    expect(rose.map(({ code }) => code)).toEqual(["EEE", "AAA"]);
    expect(fell.map(({ code }) => code)).toEqual(["BBB", "FFF"]);
  });
});

describe("rowsOfRanking", () => {
  const full = [
    raw([at("2026-12-17", 5), at("2026-12-18", 5.123)]),
    raw([at("2026-12-18", 4)], { productCode: "PLS", latestShortPosition: 4 }),
  ];
  const saved = full.slice(0, 1).map(({ points: _, ...row }) => row);

  it("keeps the history when the report is only old, as over Christmas", () => {
    expect(rowsOfRanking(saved, full)).toBe(full);
  });

  it("draws the saved copy when it is not the answer that was read", () => {
    const other = [raw([], { latestShortPosition: 9 })];
    expect(rowsOfRanking(saved, other)).toBe(saved);
    expect(rowsOfRanking(saved, undefined)).toBe(saved);
    expect(rowsOfRanking([], full)).toEqual([]);
  });
});
