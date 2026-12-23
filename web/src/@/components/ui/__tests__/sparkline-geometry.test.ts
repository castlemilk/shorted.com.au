/// <reference types="jest" />

import {
  coord,
  indexAtFraction,
  resolveSparkInk,
  sparkGeometry,
  sparkLabel,
} from "../sparkline-geometry";

describe("sparkline geometry", () => {
  it("needs two values present; one value or none is not enough data", () => {
    expect(sparkGeometry([], 96, 28)).toBeNull();
    expect(sparkGeometry([null, 3, null], 96, 28)).toBeNull();
    expect(sparkLabel("BHP short interest", null)).toBe("BHP short interest, not enough data");
    expect(sparkGeometry([1, 2], 96, 28)).not.toBeNull();
  });

  it("draws a gap as a break in the line, never an invented point", () => {
    const g = sparkGeometry([1, 2, null, null, 4, 5], 100, 20)!;
    expect(g.gaps).toBe(true);
    // Two runs: each starts with a move, nothing is drawn across the gap.
    expect(g.line.match(/M/g)).toHaveLength(2);
    expect(g.area.match(/Z/g)).toHaveLength(2);
    // Four vertices in the line, one per value present.
    expect(g.line.split(/[ML]/).filter(Boolean)).toHaveLength(4);
    expect(g.isolated).toHaveLength(0);
  });

  it("marks a value with a gap on both sides, which a path alone cannot draw", () => {
    const g = sparkGeometry([1, 2, null, 3, null, 4, 5], 100, 20)!;
    expect(g.isolated).toHaveLength(1);
    expect(g.isolated[0]!.x).toBeCloseTo(g.x(3));
    // A lone last value is the end dot, not an isolated mark.
    expect(sparkGeometry([1, 2, null, 3], 100, 20)!.isolated).toHaveLength(0);
  });

  it("draws a run with no gaps as one monotone curve", () => {
    const g = sparkGeometry([1, 3, 2, 5], 100, 20)!;
    expect(g.gaps).toBe(false);
    expect(g.line.startsWith("M")).toBe(true);
    expect(g.line.match(/M/g)).toHaveLength(1);
    expect(g.line.match(/C/g)).toHaveLength(3);
  });

  it("draws a flat series as a level line", () => {
    const g = sparkGeometry([2, 2, 2], 96, 28)!;
    const ys = g.line
      .replace(/^M/, "")
      .split(/[C ]/)
      .filter(Boolean)
      .map((pair) => Number(pair.split(",")[1]));
    expect(new Set(ys).size).toBe(1);
  });

  it("keeps coordinates to one decimal place", () => {
    expect(coord(12.345)).toBe("12.3");
    expect(coord(12)).toBe("12");
    expect(coord(-0.04)).toBe("0");
    const g = sparkGeometry([1.111, 2.777, 3.333, 0.5], 97, 29)!;
    expect(g.line).not.toMatch(/\d\.\d\d/);
    expect(g.area).not.toMatch(/\d\.\d\d/);
  });

  it("decides a trend's tone from the rounded first-to-last change", () => {
    expect(resolveSparkInk("trend", [5, null, 6])).toBe("loss");
    expect(resolveSparkInk("trend", [6, 5])).toBe("gain");
    expect(resolveSparkInk("trend-price", [5, 6])).toBe("gain");
    expect(resolveSparkInk("trend-price", [6, 5])).toBe("loss");
    // +0.004 rounds to 0.00: flat, muted, not a tiny rise painted red.
    expect(resolveSparkInk("trend", [5, 9, 5.004])).toBe("muted");
    expect(resolveSparkInk("trend", [5])).toBe("muted");
    expect(resolveSparkInk("coral", [1, 9])).toBe("coral");
  });

  it("reads the value under the pointer, stepping back over a gap", () => {
    const data = [1, 2, null, 4];
    const g = sparkGeometry(data, 100, 20)!;
    expect(indexAtFraction(data, g, 0)).toBe(0);
    expect(indexAtFraction(data, g, 1)).toBe(3);
    expect(indexAtFraction(data, g, 0.66)).toBe(1);
  });
});
