import { THEMES } from "~/@/lib/themes/registry";
import { along, arrange, asked, before, dateMarks, depthOf, placeOf, reading, scaleOf, sparkOf, spread, swarm, type Company } from "../explore";
import { sectorOf } from "../sector-of";
import { THEMED } from "../sectors";

const company = (code: string, rank: number, change: number | null, sector: Company["sector"] = "uranium"): Company => ({
  rank,
  code,
  name: `${code} Ltd`,
  pct: 20 - rank,
  change,
  sector,
});
const all = [
  company("AAA", 1, 0.5),
  company("BBB", 2, 6, "lithium"),
  company("CCC", 3, -3),
  company("DDD", 4, null),
  company("EEE", 25, 2, "health"),
];
const codes = (list: Company[]) => list.map(({ code }) => code).join(" ");
const DAY = "Short sellers are crowded into uranium.";

describe("the order", () => {
  it("is the ranking, or the biggest change one way, without those that did not move that way", () => {
    expect(codes(arrange(all, "all", "short"))).toBe("AAA BBB CCC DDD EEE");
    expect(codes(arrange(all, "all", "up"))).toBe("BBB EEE AAA");
    expect(codes(arrange(all, "all", "down"))).toBe("CCC");
    expect(codes(arrange(all, "uranium", "short"))).toBe("AAA CCC DDD");
  });

  it("picks out, in a view that shows everyone, those that were asked for", () => {
    expect(codes(all.filter((one) => asked(one, "all", "up")))).toBe("BBB EEE");
    expect(codes(all.filter((one) => asked(one, "uranium", "short")))).toBe("AAA CCC DDD");
  });
});

describe("the sentence over it", () => {
  it("is the day's own as the page opens, and the answer to anything else", () => {
    expect(reading(all, "all", "short", DAY)).toBe(DAY);
    expect(reading(all, "uranium", "short", DAY)).toBe("Three of the 20 most shorted companies are in uranium.");
    expect(reading(all, "health", "short", DAY)).toBe("EEE Ltd is the most shorted in health care, at -5.00%.");
    expect(reading(all, "all", "up", DAY)).toBe("BBB Ltd added most, from 12.00% to 18.00%.");
    expect(reading(all, "uranium", "down", DAY)).toBe("CCC Ltd dropped most in uranium, from 20.00% to 17.00%.");
    expect(reading(all, "health", "down", DAY)).toBe("Nothing dropped in health care.");
    expect(reading([], "all", "up", null)).toBeNull();
  });

  it("counts from the report's own figure, not from a rounded change", () => {
    expect(before({ pct: 14.53, change: 9.59, was: 4.95 })).toBe(4.95);
    expect(before({ pct: 14.53, change: 9.59 })).toBe(4.94);
    expect(before({ pct: 14.53, change: null })).toBeNull();
  });
});

it("says a place in words", () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 32, 100].map(placeOf)).toEqual(
    ["Most", "2nd most", "3rd most", "4th most", "11th most", "12th most", "13th most", "21st most", "32nd most", "100th most"].map(
      (words) => `${words} shorted`,
    ),
  );
});

it("colours the map in three depths each way", () => {
  expect([null, 0.9, 1, 2.5, 4, -0.9, -1, -3, -9].map((change) => depthOf({ change }))).toEqual([0, 0, 1, 2, 3, 0, -1, -2, -3]);
});

describe("the scales", () => {
  it("starts a bar at nothing, and a line where it needs to", () => {
    const bars = scaleOf([16.95, 4.95], 4, true);
    expect(bars.ticks).toEqual([0, 5, 10, 15]);
    expect(along(bars, 0)).toBe(0);
    expect(along(bars, 16.95)).toBeLessThan(100);
    expect(scaleOf([10.14, 16.9], 5).ticks).toEqual([10, 12, 14, 16, 18]);
    expect(scaleOf([8, 8], 5)).toMatchObject({ low: 8 });
    expect(along(scaleOf([8, 8], 5), 8)).toBe(0);
  });

  it("marks months, and years where there are many", () => {
    expect(dateMarks("2026-09-11", 91, 4).map(({ label }) => label)).toEqual(["Oct", "Nov", "Dec"]);
    expect(dateMarks("2025-12-11", 365, 4).map(({ label }) => label)).toEqual(["2026", "Apr", "Jul", "Oct"]);
    const long = dateMarks("2010-06-16", 6020, 4);
    expect(long.length).toBeGreaterThan(1);
    expect(long.length).toBeLessThanOrEqual(4);
    for (const { label } of long) expect(label).toMatch(/^20\d\d$/);
    expect(dateMarks("2026-12-02", 20, 4)).toEqual([{ at: 50, label: "12 Dec" }]);
    expect(dateMarks("", 0, 4)).toEqual([]);
  });

  it("keeps a nearly level line nearly level", () => {
    const { ys } = sparkOf({ start: "2026-10-01", days: [0, 50, 91], values: [8, 8.1, 8] })!;
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(10);
    expect(sparkOf({ start: "2026-10-01", days: [0], values: [8] })).toBeNull();
  });
});

it("places dots so that none covers another", () => {
  const dots = swarm(Array.from({ length: 20 }, (_, i) => company(`C${i}`, 1 + (i % 3) / 50, 0)), 10, 3, (pct) => pct * 10);
  dots.forEach((a, i) => dots.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(22.5)));
});

it("moves labels apart, in their own order, and keeps them in the box", () => {
  const out = spread([50, 52, 51, 200], 20, 0, 200);
  const sorted = [out[0]!, out[2]!, out[1]!, out[3]!];
  sorted.slice(1).forEach((place, i) => expect(place - sorted[i]!).toBeGreaterThanOrEqual(19.9));
  expect(Math.max(...spread([195, 198, 199], 20, 0, 200))).toBeLessThanOrEqual(200);
});

it("puts a company in its theme, its industry, or Other", () => {
  for (const slug of THEMED) expect(THEMES[slug]!.tickers.length).toBeGreaterThan(2);
  expect(sectorOf("PDN", "Energy")).toBe("uranium");
  expect(sectorOf("LYC", "Materials")).toBe("rare-earths");
  expect(sectorOf("RIO", "Materials")).toBe("materials");
  expect(sectorOf("ZZZ", "Insurance")).toBe("finance");
  expect(sectorOf("ZZZ", undefined)).toBe("other");
  expect(sectorOf("ZZZ", "Something new")).toBe("other");
});
