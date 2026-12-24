import { byIndustry, inView, sentiment, toTopStock } from "../top-stocks";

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
const stocks = [
  toTopStock(series("AAA", [10, 14, 12]), 1, "Materials"),
  toTopStock(series("BBB", [11, 9, 9.5]), 2, "Energy"),
  toTopStock(series("CCC", [8]), 3, "Materials"),
];
const codes = (rows: { code: string }[]) => rows.map(({ code }) => code);

describe("the ranking's views", () => {
  it("keeps the ranking, and orders the others by what they show", () => {
    expect(codes(inView(stocks, "rank"))).toEqual(["AAA", "BBB", "CCC"]);
    expect(codes(inView(stocks, "rose"))[0]).toBe("AAA");
    expect(codes(inView(stocks, "fell"))[0]).toBe("BBB");
    expect(codes(inView(stocks, "range"))).toEqual(["AAA", "BBB", "CCC"]);
  });

  it("measures the range from the high to the low, not from end to end", () => {
    expect(stocks[0]).toMatchObject({ change: 2, range: 4 });
  });

  it("thins a long trend and keeps its high, low and last value", () => {
    const values = Array.from({ length: 60 }, (_, day) => 5 + (day % 7) / 10);
    values[31] = 9;
    values[42] = 1;
    const { trend } = toTopStock(series("DDD", values), 1);
    expect(trend.length).toBeLessThanOrEqual(30);
    expect(trend).toEqual(expect.arrayContaining([9, 1]));
    expect(trend.at(-1)).toBeCloseTo(values.at(-1)!, 2);
  });
});

it("groups by industry, the one with the most stocks first", () => {
  const groups = byIndustry([...stocks, { ...stocks[2]!, code: "EEE", industry: undefined }]);
  expect(groups.map(({ name, average }) => [name, average])).toEqual([
    ["Materials", 10],
    ["Energy", 9.5],
    ["Not classified", 8],
  ]);
});

it("reads the average as the current page does", () => {
  expect(sentiment(10)).toEqual({ value: 50, label: "Neutral" });
  expect(sentiment(30)).toEqual({ value: 0, label: "Extreme fear" });
});
