import { holdingProblem, typedHolding } from "../holding";

const typed = (symbol: string, shares: string, averagePrice: string) =>
  holdingProblem(typedHolding({ symbol, shares, averagePrice }));

test("part of a share is kept, and a code may be typed small", () => {
  expect(typedHolding({ symbol: " bhp ", shares: "10.5", averagePrice: "41.2" })).toEqual({
    symbol: "BHP",
    shares: 10.5,
    averagePrice: 41.2,
  });
  expect(typed("bhp", "10.5", "41.2")).toBeNull();
  expect(typed("A2M", "5", "0")).toBeNull();
});

test("no shares, a minus and what is no code are refused, each in its own words", () => {
  expect(typed("BHP", "0", "41")).toMatch(/shares/);
  expect(typed("BHP", "-10", "41")).toMatch(/shares/);
  expect(typed("BHP", "10", "-1")).toMatch(/price/);
  expect(typed("BHP Group", "10", "41")).toMatch(/code/);
});
