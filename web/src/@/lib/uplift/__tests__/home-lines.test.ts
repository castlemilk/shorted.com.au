import type { HomeRow } from "../home-shorts";
import { dayAt, dollars, linePath, pointAlong, pointAt, shortHistory } from "../home-lines";

const row = (values: number[], days = values.map((_, i) => i), start = "2026-10-01"): HomeRow => ({
  rank: 1,
  code: "AAA",
  name: "A",
  pct: values.at(-1) ?? 0,
  change: 0,
  high: Math.max(...values),
  low: Math.min(...values),
  series: { start, days, values },
});

it("draws a path through its points", () => {
  expect(linePath([0, 100], [8, 92])).toBe("M0 8L100 92");
});

describe("the day under a pointer", () => {
  const long = row([1, 2, 3, 4], [0, 10, 20, 30]);
  const late = row([5, 6], [0, 10], "2026-10-21");

  it("is the same day on every row, and nothing on a row that had no report yet", () => {
    const day = dayAt(long, 2);
    expect(pointAt(long, day)).toBe(2);
    expect(pointAt(late, day)).toBe(0);
    expect(pointAt(late, dayAt(long, 1))).toBe(-1);
    expect(pointAlong(long, 0.6)).toBe(2);
    expect(pointAlong(long, 4)).toBe(3);
  });

  it("says since when, for a row with less history than the others", () => {
    expect(shortHistory(late, [long, late])).toBe("2026-10-21");
    expect(shortHistory(long, [long, late])).toBeUndefined();
  });
});

it("writes dollars short", () => {
  expect([2.14e9, 340.4e6, 4.6e5].map(dollars)).toEqual(["$2.1b", "$340m", "$460k"]);
});
