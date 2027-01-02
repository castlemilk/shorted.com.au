import { coverRoom, pickStory, splitTitle, type Story } from "../home-story";

const NOW = new Date("2027-01-01T02:00:00Z");
const story = (title: string, date: string, guide = false): Story => ({ title, date, guide, href: `/${title}`, kind: "Analysis" });

test("the newest of the last sixty days leads, a guide only when nothing else is there", () => {
  const old = story("old", "2026-06-23");
  const guide = story("guide", "2026-12-30", true);
  const analysis = story("analysis", "2026-12-24");
  expect(pickStory([old, analysis, guide, story("older", "2026-11-20")], NOW)).toBe(analysis);
  expect(pickStory([old, guide], NOW)).toBe(guide);
  expect(pickStory([old, story("not out yet", "2027-02-01")], NOW)).toBeNull();
});

test("a long title is split at its colon; a short one and one without are not", () => {
  expect(splitTitle("ASX Short Positioning Heading Into 2027: Five Crowded Themes and What Changes Next")).toEqual({
    main: "ASX Short Positioning Heading Into 2027",
    rest: "Five Crowded Themes and What Changes Next",
  });
  expect(splitTitle("Hormuz: the second round")).toEqual({ main: "Hormuz: the second round" });
  expect(splitTitle(`Update: ${"a word ".repeat(12)}`).rest).toBeUndefined();
});

test("a cover earns its room: a small, square or tall one is shown small", () => {
  expect(coverRoom(undefined)).toBe("none");
  expect(coverRoom({ src: "a" })).toBe("full");
  expect(coverRoom({ src: "a", width: 1600, height: 900 })).toBe("full");
  expect(coverRoom({ src: "a", width: 640, height: 360 })).toBe("small");
  expect(coverRoom({ src: "a", width: 1200, height: 1200 })).toBe("small");
});
