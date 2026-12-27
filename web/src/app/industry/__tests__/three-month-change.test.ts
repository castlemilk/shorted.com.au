import { withThreeMonthChange } from "../three-month-change";

const getTopShortsByCodes = jest.fn();
jest.mock("~/app/actions/getTopShorts", () => ({
  getTopShortsByCodes: (...args: unknown[]) => getTopShortsByCodes(...args),
}));

const STOCKS = [
  { code: "LYC", name: "LYC", shortPercent: 17.07 },
  { code: "LOT", name: "LOT", shortPercent: 16.99 },
];

// Every industry page read "+0.00%" beside every stock, and gave the code twice in place of the name.
test("gives each stock its company's name and its change over three months", async () => {
  getTopShortsByCodes.mockResolvedValue({
    timeSeries: [
      { productCode: "LYC", name: "Lynas Rare Earths", latestShortPosition: 17.07, points: [{ shortPosition: 10.24 }, { shortPosition: 17.07 }] },
    ],
  });
  const [lyc, lot] = await withThreeMonthChange(STOCKS);
  expect(getTopShortsByCodes).toHaveBeenCalledWith("3m", ["LYC", "LOT"]);
  expect(lyc!.name).toBe("Lynas Rare Earths");
  expect(lyc!.change).toBeCloseTo(6.83);
  expect(lot).toEqual(STOCKS[1]);
});

test("claims no change when the figures did not load", async () => {
  getTopShortsByCodes.mockResolvedValue(undefined);
  expect((await withThreeMonthChange(STOCKS)).map(({ change }) => change)).toEqual([undefined, undefined]);
});
