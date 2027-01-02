import type { HomeRow } from "../home-shorts";
import {
  dayAt,
  dollars,
  heightsAt,
  linePath,
  lineUp,
  monthStarts,
  pointAlong,
  pointAt,
  shapeOf,
  shortHistory,
  widest,
} from "../home-lines";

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

describe("a line in the list", () => {
  it("stands taller for a bigger swing, on one scale, and never under its least height", () => {
    const rows = [row([5, 15]), row([5, 7.5]), row([5, 5.01]), row([5, 5])];
    const span = widest(rows);
    const heights = rows.map((one) => {
      const { top, bottom } = shapeOf(one, span)!;
      return bottom - top;
    });
    expect(heights[0]).toBeCloseTo(84);
    expect(heights[1]).toBeCloseTo(42);
    expect(heights[2]).toBeCloseTo(22);
    expect(heights[3]).toBeCloseTo(22);
  });

  it("marks where the high and the low happened, and places points by date", () => {
    const shape = shapeOf(row([5, 9, 2, 6], [0, 1, 5, 10]), 7)!;
    expect(shape).toMatchObject({ high: 1, low: 2, xs: [0, 10, 50, 100] });
    expect(shape.ys[1]).toBe(shape.top);
    expect(shape.ys[2]).toBe(shape.bottom);
    expect(linePath([0, 100], [8, 92])).toBe("M0 8L100 92");
    expect(shapeOf(row([5]), 7)).toBeNull();
  });

  it("fills its box when it stands alone, by day where days are given", () => {
    expect(lineUp([5, 9, 2, 6], [0, 1, 5, 10])).toEqual({ xs: [0, 10, 50, 100], ys: [57.1, 0, 100, 42.9], high: 1, low: 2 });
    expect(lineUp([1, 2, 3]).xs).toEqual([0, 50, 100]);
    expect(lineUp([4, 4])).toMatchObject({ ys: [50, 50] });
  });

  it("reads one line's height where another has its points", () => {
    expect(heightsAt({ xs: [0, 50, 100], ys: [10, 20, 40] }, [0, 25, 75, 100])).toEqual([10, 15, 30, 40]);
  });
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

test("months are named where they start, and not where the name would leave the chart", () => {
  const from = (start: string, last: number) => monthStarts({ start, days: [0, last], values: [1, 2] });
  expect(from("2026-09-18", 91)).toEqual([
    { name: "Oct", x: expect.closeTo(14.3, 1) as number },
    { name: "Nov", x: expect.closeTo(48.4, 1) as number },
    { name: "Dec", x: expect.closeTo(81.3, 1) as number },
  ]);
  expect(from("2026-10-01", 91).map(({ name }) => name)).toEqual(["Oct", "Nov", "Dec"]);
  expect(from("2026-12-03", 20)).toEqual([]);
  expect(from("2026-12-03", 0)).toEqual([]);
});
