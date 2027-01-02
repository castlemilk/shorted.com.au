import { biggestJump, crossings, firstLevel, levelSentence, levelTicks, toLevel, weekly } from "../alert-levels";

const series = (...values: number[]) =>
  // Weekdays from Monday 5 October 2026.
  values.map((value, at) => ({
    date: new Date(Date.UTC(2026, 9, 5 + Math.floor(at / 5) * 7 + (at % 5))).toISOString().slice(0, 10),
    value,
  }));

describe("what an alert on a level would have done", () => {
  it("fires on the report that reaches the level, and not while the stock stays there", () => {
    const points = series(9.8, 10, 10.4, 9.9, 12);
    expect(crossings(points, 10).map(({ date }) => date)).toEqual(["2026-10-06", "2026-10-09"]);
    expect(crossings(points, 13)).toEqual([]);
  });

  it("compares a weekly alert's last reports", () => {
    const points = series(9, 11, 9, 11, 9, 9, 9, 9, 9, 10.5);
    expect(crossings(points, 10)).toHaveLength(3);
    expect(weekly(points).map(({ date }) => date)).toEqual(["2026-10-09", "2026-10-16"]);
    expect(crossings(weekly(points), 10)).toHaveLength(1);
  });

  it("says so in words", () => {
    expect(levelSentence(series(9, 10.5, 9.8), 10)).toBe(
      "Since October, this would have emailed you once, on 6 Oct.",
    );
    expect(levelSentence(series(9, 11, 9, 11, 9, 11, 9, 11, 9), 10)).toBe(
      "Since October, this would have emailed you 4 times, most recently on 8 Oct, 12 Oct and 14 Oct.",
    );
    expect(levelSentence(series(9, 9.25), 12)).toBe(
      "It hasn’t been this high since October. It’s 2.75 points away.",
    );
    expect(levelSentence(series(12, 12.4), 10)).toBe(
      "It has been above 10% since October, so this may stay quiet for a while.",
    );
    expect(levelSentence(series(9, 12.4), 10)).toBe(
      "It’s already above 10%. You’d hear when it drops below and climbs back, as it did on 6 Oct.",
    );
    expect(levelSentence([], 10)).toBe("");
  });

  it("starts clear of where the stock is, on a step that can be set", () => {
    expect([17.07, 9.9, 0.42, undefined].map(firstLevel)).toEqual([18, 11, 1, 10]);
    expect([12.3, 0, 90].map(toLevel)).toEqual([12.5, 0.5, 50]);
    expect(biggestJump(series(9, 10.43, 10))).toBe(1.43);
    expect(biggestJump(series(9, 8))).toBeNull();
  });

  it("marks six round levels at most, inside the chart", () => {
    expect(levelTicks(2.1, 18.4)).toEqual([5, 10, 15]);
    expect(levelTicks(9.2, 10.6)).toEqual([9.5, 10, 10.5]);
    expect(levelTicks(0, 1)).toEqual([0, 0.5, 1]);
  });
});
