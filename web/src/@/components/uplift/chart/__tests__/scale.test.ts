import {
  areaPath,
  extent,
  indexRange,
  lastAtOrBefore,
  linePath,
  nearest,
  niceTicks,
  tickDecimals,
  timeTicks,
  volumeCap,
} from "../scale";

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const points = [0, 1, 2, 5, 6].map((day) => ({ t: day * DAY, v: day }));

describe("ticks", () => {
  it("are round and stay inside the range", () => {
    expect(niceTicks(27, 63, 4)).toEqual([30, 40, 50, 60]);
    expect(niceTicks(7.4, 15.2, 3)).toEqual([10, 15]);
    expect(niceTicks(5, 5, 4)).toEqual([]);
  });

  it("show only the decimals that tell them apart", () => {
    expect(tickDecimals([10, 20])).toBe(0);
    expect(tickDecimals([10, 12.5])).toBe(1);
    expect(tickDecimals([0.1, 0.15])).toBe(2);
  });

  it("name days on a month, months on a year and years on a decade", () => {
    const names = (from: string, to: string, gap = 0) =>
      timeTicks(at(from), at(to), (t) => t / DAY, gap).map(({ text }) => text);
    expect(names("2026-11-10", "2026-12-10")[0]).toBe("10 Nov");
    expect(names("2025-11-15", "2026-03-15")).toEqual(["Dec", "2026", "Feb", "Mar"]);
    expect(names("2016-06-01", "2020-06-01")).toEqual(["2017", "2018", "2019", "2020"]);
  });

  it("thin out when they would touch", () => {
    const x = (t: number) => t / DAY;
    const all = timeTicks(at("2025-12-15"), at("2026-12-15"), x, 0);
    expect(timeTicks(at("2025-12-15"), at("2026-12-15"), x, 60)).toHaveLength(Math.ceil(all.length / 2));
  });
});

describe("reading the series", () => {
  it("takes the last report at or before a session, never a later one", () => {
    expect(lastAtOrBefore(points, 4 * DAY)).toBe(2);
    expect(lastAtOrBefore(points, -2 * DAY)).toBe(-1);
    expect(lastAtOrBefore(points, 99 * DAY)).toBe(4);
    expect(lastAtOrBefore([], 0)).toBe(-1);
  });

  it("snaps to the nearest session", () => {
    expect(nearest(points, 3 * DAY)).toBe(2);
    expect(nearest(points, 4 * DAY)).toBe(3);
    expect(nearest(points, -9 * DAY)).toBe(0);
    expect(nearest([], 0)).toBe(-1);
  });

  it("finds the part of a series inside a window", () => {
    expect(indexRange(points, DAY, 5 * DAY)).toEqual([1, 3]);
    expect(indexRange(points, 3 * DAY, 4 * DAY)).toBeNull();
  });
});

describe("shapes", () => {
  const x = (i: number) => i * 10;
  const y = (v: number) => v;

  it("lift the pen over a gap and never bridge it", () => {
    expect(linePath([1, 2, null, 4, 5], [0, 4], x, y)).toBe(
      "M0.0 1.0L10.0 2.0M30.0 4.0L40.0 5.0",
    );
    expect(areaPath([1, 2, null, 4, 5], 0, [0, 4], x, y).match(/Z/g)).toHaveLength(2);
  });

  it("measure every list over its own range", () => {
    expect(
      extent([
        { values: [9, 2, 3], range: [1, 2] },
        { values: [null, 7], range: [0, 1] },
      ]),
    ).toEqual([2, 7]);
    expect(extent([{ values: [null], range: [0, 0] }])).toBeNull();
  });
});

describe("volumeCap", () => {
  it("keeps the true top on an ordinary run", () => {
    expect(volumeCap([1, 2, 3, 4])).toBe(4);
  });

  it("cuts one huge day so the rest can be read", () => {
    const run = [...Array.from({ length: 99 }, () => 100), 5000];
    expect(volumeCap(run)).toBe(125);
  });

  it("has a scale with nothing traded", () => {
    expect(volumeCap([0, 0])).toBe(1);
  });
});
