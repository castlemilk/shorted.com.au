import { correctWeeklyUnits } from "../weekly-corrections";

it("corrects only reviewed position changes and preserves price returns", () => {
  const original = "19.41% short to 11.38% (-8.03%) [ref-1]. 9.25% (-3.27%). Price $1.33 (-3.27%).";
  const fixed = correctWeeklyUnits("2026-W49", original);
  expect(fixed).toBe(
    "19.41% short to 11.38% (down 8.03 percentage points) [ref-1]. 9.25% (-3.27pp). Price $1.33 (-3.27%).",
  );
  expect(correctWeeklyUnits("2026-W49", fixed)).toBe(fixed);
  expect(correctWeeklyUnits("2026-W48", original)).toBe(original);
  expect(correctWeeklyUnits("2026-W49", "PLS down -8.03pp")).toBe(
    "PLS down 8.03 percentage points",
  );
});
