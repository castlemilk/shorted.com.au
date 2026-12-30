import { dayStory, incompleteReports, longDay, ordinal, type Report } from "../home-day";

/** Thirty made-up companies, evenly spread, in order. */
const codes = Array.from({ length: 30 }, (_, i) => `C${String(i + 1).padStart(2, "0")}`);
const report = (date: string, moves: Record<string, number> = {}, extra: object = {}): Report => ({
  date,
  rows: codes
    .map((code, i) => ({ code, name: `${code} Ltd`, pct: 20 - i * 0.5 + (moves[code] ?? 0), ...extra }))
    .sort((a, b) => b.pct - a.pct),
});
const before = report("2026-12-17");

describe("the day's story", () => {
  it("leads with the biggest move, and names what it passed in the order it met them", () => {
    const story = dayStory(report("2026-12-18", { C28: 4.27, C09: -1.85, C25: 0.4 }), before)!;
    expect(story).toMatchObject({ kind: "move", date: "2026-12-18", since: "2026-12-17" });
    expect(story.lead).toMatchObject({ code: "C28", change: 4.27, from: 28, to: 20 });
    expect(story.lead!.passed.slice(0, 3)).toEqual(["C27", "C26", "C25"]);
    expect(story.lead!.passed).toHaveLength(8);
    expect(story.sides).toMatchObject([
      { label: "Biggest fall", code: "C09", change: -1.85, from: 9 },
      { label: "Outside the top 20", code: "C25", change: 0.4 },
    ]);
  });

  it("turns round when a fall leads", () => {
    const story = dayStory(report("2026-12-18", { C02: -3.2, C20: 1.1 }), before)!;
    expect(story.lead).toMatchObject({ code: "C02", from: 2, to: 8, passed: ["C03", "C04", "C05", "C06", "C07", "C08"] });
    expect(story.sides[0]).toMatchObject({ label: "Biggest rise", code: "C20" });
  });

  it("tells the month's biggest move on a quiet day, dated at both ends", () => {
    const month = report("2026-11-18", { C05: -4 });
    const story = dayStory(report("2026-12-18", { C28: 0.6 }), before, month)!;
    expect(story).toMatchObject({ kind: "quiet", date: "2026-12-18", since: "2026-11-18" });
    expect(story.lead).toMatchObject({ code: "C05", change: 4, to: 5 });
    // A new first place is news, however small the step that took it.
    expect(dayStory(report("2026-12-18", { C02: 0.6 }), before, month)!.kind).toBe("move");
  });

  it("compares nothing with a report that looks incomplete", () => {
    const fallen = Object.fromEntries(codes.slice(0, 19).map((code) => [code, -2]));
    const story = dayStory(report("2026-12-10", fallen), report("2026-12-09"))!;
    expect(story).toMatchObject({ kind: "incomplete", sides: [], together: { way: "fell", of: 20 } });
    expect(story.together!.count).toBeGreaterThanOrEqual(17);
    expect(story.lead).toBeUndefined();
    // Everyone down a hair is a slow day.
    const slow = Object.fromEntries(codes.map((code) => [code, -0.02]));
    expect(dayStory(report("2026-12-10", { ...slow, C28: 3 }), report("2026-12-09"))!.kind).toBe("move");
  });

  it("leaves out a move that shares on issue made, and says nothing with nothing to say", () => {
    const now = report("2026-12-18", { C28: 4.27, C09: -1.2 });
    const was: Report = { ...before, rows: before.rows.map((row) => ({ ...row, issued: 1000 })) };
    const placed: Report = {
      ...now,
      rows: now.rows.map((row) => ({ ...row, issued: row.code === "C28" ? 1200 : 1010 })),
    };
    expect(dayStory(placed, was)!.lead!.code).toBe("C09");
    expect(dayStory(report("2026-12-18"), before)).toBeNull();
    expect(dayStory(now, undefined)).toBeNull();
  });
});

describe("incomplete reports in a history", () => {
  const dates = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const history = (drop: number[]) =>
    codes.slice(0, 20).map((code, i) => ({
      code,
      dates,
      values: dates.map((_, day) => 20 - i * 0.5 + day * 0.01 - (drop.includes(day) && i !== 3 ? 2 : 0)),
    }));

  it("finds the gaps and not the days on which the filings came back", () => {
    expect(incompleteReports(history([1, 3]))).toEqual(["2026-12-08", "2026-12-10"]);
    expect(incompleteReports(history([]))).toEqual([]);
  });

  it("takes a fall that lasts for the market's own", () => {
    const long = Array.from({ length: 8 }, (_, day) => `2026-12-${String(day + 1).padStart(2, "0")}`);
    const fell = codes.slice(0, 20).map((code) => ({ code, dates: long, values: long.map((_, day) => (day > 1 ? 8 : 10)) }));
    expect(incompleteReports(fell).length).toBeLessThanOrEqual(3);
  });
});

it("writes places and days as people say them", () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 30, 101].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "30th", "101st"]);
  expect(longDay("2026-12-08")).toBe("8 December");
});
