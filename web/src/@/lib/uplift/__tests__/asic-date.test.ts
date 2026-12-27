import { asicDate } from "../asic-date";

const NOW = Date.parse("2026-12-27T04:00:00Z");

test("a report's own date is kept, however old", () => {
  expect(asicDate("2026-12-18", NOW)).toBe("2026-12-18");
  expect(asicDate("2026-10-30T00:00:00.000Z", NOW)).toBe("2026-10-30T00:00:00.000Z");
});

test("the present moment, which stands in when no report was read, is never a report's date", () => {
  expect(asicDate("2026-12-27T03:59:00.000Z", NOW)).toBeNull();
  expect(asicDate("2026-12-27", NOW)).toBeNull();
});

test("no date and a broken one are no date", () => {
  for (const value of [undefined, null, "", "soon"]) expect(asicDate(value, NOW)).toBeNull();
});
