/** @jest-environment node */
import { gapOf, pairSeries, rebased } from "../pair-series";

const at = (date: string, v: number) => ({ t: Date.parse(date), v });

describe("pairSeries", () => {
  // A report is stamped at some hour of its day, and not the same one for every stock.
  const a = [at("2026-12-01T00:00:00Z", 5), at("2026-12-03T00:00:00Z", 6), at("2026-12-05T00:00:00Z", 7)];
  const b = [at("2026-12-02T13:00:00Z", 2), at("2026-12-04T13:00:00Z", 3)];

  it("holds each stock's last value between reports, and none outside its own", () => {
    expect(pairSeries(a, b)).toEqual({
      labels: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"],
      a: [5, 5, 6, 6, 7],
      b: [null, 2, 2, 3, null],
    });
  });

  it("can start where both have a value", () => {
    const pair = pairSeries(a, b, { overlap: true })!;
    expect(pair.labels[0]).toBe("2026-12-02");
    expect(gapOf(pair)).toEqual([3, 4, 3, null]);
  });

  it("stays even and ends on the newest day when it is thinned", () => {
    const long = [at("2025-12-05T00:00:00Z", 1), at("2026-12-05T00:00:00Z", 2)];
    const { labels } = pairSeries(long, long, { most: 60 })!;
    expect(labels.length).toBeLessThanOrEqual(61);
    expect(labels.at(-1)).toBe("2026-12-05");
    const steps = labels.slice(1).map((day, i) => Date.parse(day) - Date.parse(labels[i]!));
    expect(new Set(steps).size).toBe(1);
  });

  it("is null without two histories", () => {
    expect(pairSeries(a, [])).toBeNull();
  });
});

it("starts an index at 100", () => {
  expect(rebased([null, 4, 5, null, 2])).toEqual([null, 100, 125, null, 50]);
});
