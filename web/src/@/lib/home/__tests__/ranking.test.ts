import { HOME_PERIOD_3M } from "../model";
import { buildMovers1m, largestRise } from "../movers";
import { buildRanking, industryLookupFrom, mostShorted, tenPlusCount } from "../ranking";
import { alignSeries, isoDayOf, toHomeSeries, type LooseTopShortsRow } from "../series";
import { groupByIndustry } from "../treemap";

/** A GetTopShorts row whose points are [ISO day, percent] pairs. */
function row(code: string, points: Array<[string, number]>, name = `${code} Limited`): LooseTopShortsRow {
  return {
    productCode: code,
    name,
    latestShortPosition: points.at(-1)?.[1] ?? 0,
    points: points.map(([day, pct]) => ({ timestamp: `${day}T00:00:00Z`, shortPosition: pct })),
  };
}

function build(rows: LooseTopShortsRow[], industries?: Map<string, string>) {
  return buildRanking(rows, {
    period: HOME_PERIOD_3M,
    periodLabel: "the 3 months",
    limit: 100,
    industries,
  })!.ranking;
}

describe("dates from every transport", () => {
  it("reads protobuf, KV and RFC 3339 timestamps as the same Sydney day", () => {
    const utcMidnight = Date.UTC(2026, 11, 11) / 1000;
    expect(isoDayOf({ seconds: BigInt(utcMidnight) })).toBe("2026-12-11");
    expect(isoDayOf({ seconds: String(utcMidnight) })).toBe("2026-12-11");
    expect(isoDayOf("2026-12-11T00:00:00Z")).toBe("2026-12-11");
    // Sydney midnight stored as an instant is the previous UTC day.
    expect(isoDayOf("2026-12-10T13:00:00Z")).toBe("2026-12-11");
    expect(isoDayOf(null)).toBeNull();
  });

  it("drops undated or negative points and sorts the rest", () => {
    const series = toHomeSeries({
      productCode: "abc",
      name: "ABC",
      points: [
        { timestamp: "2026-12-11T00:00:00Z", shortPosition: 2 },
        { timestamp: null, shortPosition: 9 },
        { timestamp: "2026-12-09T00:00:00Z", shortPosition: -1 },
        { timestamp: "2026-12-10T00:00:00Z", shortPosition: 1 },
      ],
    });
    expect(series?.code).toBe("ABC");
    expect(series?.points).toEqual([
      { date: "2026-12-10", pct: 1 },
      { date: "2026-12-11", pct: 2 },
    ]);
  });
});

describe("buildRanking", () => {
  const rows = [
    row("AAA", [["2026-09-14", 10], ["2026-10-01", 11], ["2026-12-11", 12.5]]),
    // Not reported on the period's first session: no change, a note.
    row("BBB", [["2026-10-01", 8], ["2026-12-11", 11]]),
    // Older than the report: keeps its own date, no change.
    row("CCC", [["2026-09-14", 9], ["2026-12-04", 10.5]]),
    row("DDD", [["2026-09-14", 4], ["2026-12-11", 3]]),
  ];

  it("dates the ranking by its newest report and the change by the first session", () => {
    const ranking = build(rows);
    expect(ranking.to).toBe("2026-12-11");
    expect(ranking.from).toBe("2026-09-14");
    expect(ranking.total).toBe(4);
    expect(ranking.rows.map((r) => r.change)).toEqual([2.5, null, null, -1]);
    expect(ranking.rows[1]?.changeNote).toBe("Not reported on 14 Sep");
  });

  it("keeps a row older than the report on its own date", () => {
    const old = build(rows).rows[2]!;
    expect(old.date).toBe("2026-12-04");
    expect(old.si).toBe(10.5);
    expect(old.change).toBeNull();
    expect(old.changeNote).toBe("Latest figure is from 4 Dec");
  });

  it("aligns every series to one date axis with gaps where a row has no report", () => {
    const ranking = build(rows);
    expect(ranking.dates).toEqual(["2026-09-14", "2026-10-01", "2026-12-04", "2026-12-11"]);
    expect(ranking.rows[1]?.series).toEqual([null, 8, null, 11]);
    expect(ranking.rows.every((r) => r.series?.length === ranking.dates.length)).toBe(true);
  });

  it("withholds a change across the ZIP consolidation", () => {
    const ranking = build([row("ZIP", [["2026-09-14", 5], ["2026-12-11", 6]])]);
    expect(ranking.rows[0]?.change).toBeNull();
    expect(ranking.rows[0]?.changeNote).toBe("Share consolidation in the period");
  });

  it("caps the axis, dropping the dates fewest rows carry but never the ends", () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"];
    const full = row("AAA", days.map((d, i) => [d, i + 1] as [string, number]));
    const thin = row("BBB", [["2026-12-01", 1], ["2026-12-03", 2], ["2026-12-05", 3]]);
    const aligned = alignSeries([toHomeSeries(full)!, toHomeSeries(thin)!], 3);
    expect(aligned.dates).toEqual(["2026-12-01", "2026-12-03", "2026-12-05"]);
    expect(aligned.values).toEqual([[1, 3, 5], [1, 2, 3]]);
  });

  it("takes industries from the summary, leaving placeholders out", () => {
    const industries = industryLookupFrom([
      { productCode: "AAA", industry: "Materials" },
      { productCode: "DDD", industry: "Class Pend" },
    ]);
    const ranking = build(rows, industries);
    expect(ranking.rows.map((r) => r.industry)).toEqual(["Materials", null, null, null]);
    const { groups, ungrouped } = groupByIndustry(ranking.rows);
    expect(groups.map((g) => [g.name, g.href, g.rows.length])).toEqual([
      ["Materials", "/industry/materials", 1],
    ]);
    expect(ungrouped).toBe(3);
  });
});

describe("figures", () => {
  it("names the first row dated as at and counts 10% or more over those rows only", () => {
    const ranking = build([
      row("OLD", [["2026-09-14", 20], ["2026-12-04", 21]]),
      row("AAA", [["2026-09-14", 9], ["2026-12-11", 9.996]]),
      row("BBB", [["2026-09-14", 9], ["2026-12-11", 9.99]]),
    ]);
    expect(mostShorted(ranking.rows, "2026-12-11")?.code).toBe("AAA");
    // 9.996 reads 10.00% and counts; 9.99 does not; OLD is excluded.
    expect(tenPlusCount(ranking.rows, "2026-12-11")).toEqual({
      count: 1,
      of: 2,
      excluded: 1,
      threshold: 10,
      label: "10% or more short",
    });
    expect(mostShorted(ranking.rows, "2026-12-18")).toBeNull();
    expect(tenPlusCount(ranking.rows, "2026-12-18")).toBeNull();
  });
});

describe("buildMovers1m", () => {
  const ranking = build([
    row("AAA", [["2026-09-14", 10], ["2026-12-11", 12]]),
    row("BBB", [["2026-09-14", 10], ["2026-12-11", 11]]),
    row("CCC", [["2026-09-14", 10], ["2026-12-11", 10]]),
    row("DDD", [["2026-09-14", 10], ["2026-12-11", 9]]),
    row("EEE", [["2026-09-14", 10], ["2026-12-11", 8]]),
  ]);
  const month = [
    row("AAA", [["2026-11-12", 11], ["2026-12-11", 12]]),
    // Ties with AAA as displayed: code order decides.
    row("BBB", [["2026-11-12", 10.001], ["2026-12-11", 11.001]]),
    row("CCC", [["2026-11-12", 10.002], ["2026-12-11", 10]]),
    row("DDD", [["2026-11-12", 10], ["2026-12-11", 9]]),
    // EEE is missing: fewer than two reports in the month.
  ];

  it("ranks rises and falls on the displayed change, ties in code order, fewer than five when fewer qualify", () => {
    const movers = buildMovers1m(ranking.rows, month, "2026-12-11")!;
    expect(movers.from).toBe("2026-11-12");
    expect(movers.to).toBe("2026-12-11");
    expect(movers.rises.map((r) => r.code)).toEqual(["AAA", "BBB"]);
    // CCC's -0.002 reads 0.00: neither a rise nor a fall.
    expect(movers.falls.map((r) => r.code)).toEqual(["DDD"]);
    expect(movers.rises[0]?.series).toEqual([11, 12]);
    expect(movers.rows.find((r) => r.code === "EEE")).toMatchObject({
      change: null,
      changeNote: "Fewer than two reports in the month",
      series: null,
    });
    expect(largestRise(movers)).toMatchObject({
      row: { code: "AAA", change: 1 },
      from: "2026-11-12",
      to: "2026-12-11",
    });
  });

  it("is null when the month's read is from another report", () => {
    expect(buildMovers1m(ranking.rows, month, "2026-12-18")).toBeNull();
    expect(buildMovers1m(ranking.rows, [], "2026-12-11")).toBeNull();
    expect(largestRise(null)).toBeNull();
  });
});
