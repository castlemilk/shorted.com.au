import { compareShortPositions, trailingComparison } from "../short-comparison";

const first = { date: "2026-11-06", pct: 1, totalProductInIssue: 100 };
const last = { date: "2026-12-07", pct: 0, totalProductInIssue: 100 };

it("distinguishes zero and stable observations from missing or reversed dates", () => {
  expect(trailingComparison("WTC", [first, last], 30)).toEqual({
    change: -1,
    from: first.date,
    to: last.date,
  });
  expect(compareShortPositions("WTC", first, { ...last, pct: 1 }).change).toBe(0);
  for (const date of ["2026-02-31", "2026-12-07", "", "2026-12-08"]) {
    expect(compareShortPositions("WTC", { ...first, date }, last).change).toBeNull();
  }
  expect(trailingComparison("WTC", [last], 30).change).toBeNull();
});

it("checks the entire window and resumes once the break is outside it", () => {
  const changed = { date: "2026-11-12", pct: 1, basisChanged: true };
  expect(trailingComparison("WTC", [first, changed, last], 30).reason).toBe("shares-on-issue");
  expect(trailingComparison("WTC", [first, changed, last], 7).change).toBe(-1);
  expect(
    compareShortPositions("WTC", first, { ...last, totalProductInIssue: 90 }).change,
  ).toBeNull();
  for (const code of ["ZIP", "ZIPDC"]) {
    expect(trailingComparison(code, [first, last], 30).reason).toBe("consolidation");
    expect(compareShortPositions(code, { ...first, date: "2026-12-02" }, last).change).toBe(-1);
  }
});
