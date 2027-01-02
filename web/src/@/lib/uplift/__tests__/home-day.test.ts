import { incompleteReports, longDay } from "../home-day";

const codes = Array.from({ length: 20 }, (_, i) => `C${i}`);
/** Histories in which the named days hold half of each figure, as when filings are missing. */
const histories = (dates: string[], holes: string[], spared = 0) =>
  codes.map((code, i) => ({
    code,
    dates,
    values: dates.map((date, day) => (holes.includes(date) && i >= spared ? 5 : 10) + i / 10 + day / 100),
  }));
const DATES = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];

describe("incomplete reports", () => {
  it("finds the days on which nearly all of them fell together, the newest one too", () => {
    expect(incompleteReports(histories(DATES, ["2026-12-08", "2026-12-10"]))).toEqual(["2026-12-08", "2026-12-10"]);
    expect(incompleteReports(histories(DATES, ["2026-12-11"]))).toEqual(["2026-12-11"]);
  });

  it("leaves a real day alone: some held, or a small drift the same way", () => {
    expect(incompleteReports(histories(DATES, ["2026-12-08"], 4))).toEqual([]);
    const slow = codes.map((code, i) => ({ code, dates: DATES, values: DATES.map((_, day) => 10 + i - day / 50) }));
    expect(incompleteReports(slow)).toEqual([]);
  });

  it("takes a fall that lasts for the market's own", () => {
    const dates = Array.from({ length: 8 }, (_, i) => `2026-12-1${i}`);
    expect(incompleteReports(histories(dates, dates.slice(2)))).toEqual(dates.slice(2, 5));
  });
});

test("a day in words", () => {
  expect(longDay("2026-12-18")).toBe("18 December");
  expect(longDay("2026-12-18", true)).toBe("18 December 2026");
  expect(longDay("")).toBe("");
});
