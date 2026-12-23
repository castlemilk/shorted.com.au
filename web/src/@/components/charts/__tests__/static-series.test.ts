import { dateTickIndices, gapAreaPath, gapLinePath, lastIndex, paneScale, runs, slotX } from "../static-series";

const x = (i: number) => i * 10;
const y = (v: number) => 100 - v;

describe("static series geometry", () => {
  it("breaks a line at every missing value and keeps a lone value as a dot", () => {
    const values = [1, 2, null, 4, null, null, 7, 8, undefined];
    expect(runs(values)).toEqual([
      [0, 1],
      [3, 3],
      [6, 7],
    ]);
    // Three separate subpaths: one per run, never a segment across a gap.
    const d = gapLinePath(values, x, y);
    expect(d.match(/M/g)).toHaveLength(3);
    expect(d).toBe("M0,99L10,98M30,96L30,96M60,93L70,92");
    expect(gapLinePath([null, Number.NaN], x, y)).toBe("");
  });

  it("closes each run of two or more values down to the baseline and skips lone values", () => {
    expect(gapAreaPath([5, 6, null, 9], x, y, 100)).toBe("M0,95L10,94L10,100L0,100Z");
  });

  it("scales a pane top to bottom and centres each session in its slot", () => {
    const s = paneScale({ min: 0, max: 10 }, 20, 100);
    expect(s(10)).toBe(20);
    expect(s(0)).toBe(120);
    expect(s(5)).toBe(70);
    const sx = slotX(4, 1000);
    expect([0, 3].map(sx)).toEqual([125, 875]);
  });

  it("labels the first and last date and spreads the rest evenly", () => {
    expect(dateTickIndices(63, 4)).toEqual([0, 21, 41, 62]);
    expect(dateTickIndices(2, 4)).toEqual([0, 1]);
    expect(dateTickIndices(1, 4)).toEqual([0]);
    expect(dateTickIndices(0, 4)).toEqual([]);
    expect(lastIndex([1, null, 3, null])).toBe(2);
    expect(lastIndex([null])).toBe(-1);
  });
});
