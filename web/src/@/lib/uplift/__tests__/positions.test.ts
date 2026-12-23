import { addPositions, lowAndHigh, movers, samePositions } from "../positions";
import { toTopStock } from "../top-stocks";

const series = (code: string, values: number[]) => ({
  productCode: code,
  name: `${code} LIMITED`,
  latestShortPosition: values.at(-1)!,
  points: values.map((shortPosition, day) => ({
    timestamp: new Date(Date.UTC(2026, 8, 1 + day)).toISOString(),
    shortPosition,
    totalProductInIssue: 1000,
  })),
});

describe("the pages of the list", () => {
  it("counts on from the page before, and drops a stock it already has", () => {
    const first = addPositions([], { timeSeries: [series("AAA", [9, 10]), series("BBB", [8, 9])], offset: 2 }, { offset: 0, limit: 2 });
    expect(first).toMatchObject({ next: 2, ended: false });
    const both = addPositions(first.stocks, { timeSeries: [series("BBB", [8, 9]), series("CCC", [7, 8])], offset: 4 }, { offset: 2, limit: 2 });
    expect(both.stocks.map(({ rank, code }) => `${rank} ${code}`)).toEqual(["1 AAA", "2 BBB", "3 CCC"]);
  });

  it("goes by the offset, since the API leaves out a stock with one report", () => {
    const page = addPositions([], { timeSeries: [series("AAA", [9, 10])], offset: 2 }, { offset: 0, limit: 2 });
    expect(page).toMatchObject({ next: 2, ended: false });
  });

  it("ends when the API read fewer than it was asked for", () => {
    expect(addPositions([], { timeSeries: [], offset: 40 }, { offset: 40, limit: 50 }).ended).toBe(true);
    expect(addPositions([], { timeSeries: [series("AAA", [1, 1])], offset: 41 }, { offset: 40, limit: 50 }).ended).toBe(true);
  });

  it("takes rows with no offset as a full page", () => {
    const page = addPositions([], { timeSeries: [series("AAA", [9, 10])] }, { offset: 0, limit: 20 });
    expect(page).toMatchObject({ next: 20, ended: false });
  });

  it("asks for the rows on screen again in a new period, up to a limit", () => {
    expect(samePositions(70)).toEqual({ offset: 0, limit: 70 });
    expect(samePositions(790)).toEqual({ offset: 0, limit: 120 });
    expect(samePositions(0)).toEqual({ offset: 0, limit: 20 });
  });
});

describe("the movers", () => {
  const stocks = [series("UP", [1, 3]), series("DOWN", [5, 4]), series("WIDE", [6, 9, 6])].map((raw, index) =>
    toTopStock(raw, index + 1),
  );
  it("puts rises, falls and ranges in their own order, and a flat stock in neither", () => {
    const { rose, fell, widest } = movers(stocks);
    expect(rose.map(({ code }) => code)).toEqual(["UP"]);
    expect(fell.map(({ code }) => code)).toEqual(["DOWN"]);
    expect(widest[0]?.code).toBe("WIDE");
  });
  it("reads the low and the high of the period", () => {
    expect(lowAndHigh(stocks[2]!)).toEqual([6, 9]);
    expect(lowAndHigh({ ...stocks[0]!, trend: [] })).toEqual([3, 3]);
  });
});
