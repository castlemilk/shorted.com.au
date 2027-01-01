import { formatDollars } from "../screener-filters";

test("a net purchase of next to nothing is $0, never -$0", () => {
  expect([0, -0.2, 0.3].map(formatDollars)).toEqual(["$0", "$0", "$0"]);
  expect(formatDollars(-2_500_000)).toMatch(/^-\$2\.5/);
});
