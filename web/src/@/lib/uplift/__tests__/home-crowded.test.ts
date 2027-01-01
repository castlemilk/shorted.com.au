import { upliftHomeStocks } from "~/@/mocks/fixtures/uplift-home";
import { crowdedThemes } from "../home-crowded";

const stocks = (...codes: string[]) => codes.map((code, i) => ({ code, pct: 20 - i }));

test("the themes with the most companies among the twenty most shorted, and who they are", () => {
  expect(crowdedThemes(upliftHomeStocks)).toEqual([
    { slug: "uranium", name: "Uranium", codes: ["LOT", "PDN", "BOE", "DYL", "SLX"] },
    { slug: "lithium", name: "Lithium", codes: ["LTR", "VUL", "PLS", "ELV"] },
  ]);
});

test("other companies make other themes", () => {
  expect(crowdedThemes(stocks("CBA", "WBC", "NAB", "ANZ", "BHP")).map(({ slug }) => slug)).toEqual(["banks"]);
});

test("two companies are no crowd, and a day without one has none", () => {
  expect(crowdedThemes(stocks("PDN", "BOE", "FLT"))).toEqual([]);
  expect(crowdedThemes([])).toEqual([]);
});

test("only the top of the ranking counts, in whatever order it comes", () => {
  const low = stocks("FLT", "ZIP", "4DX", "PDN", "BOE", "LOT").reverse();
  expect(crowdedThemes(low, 5)).toEqual([]);
  expect(crowdedThemes(low, 6)[0]?.codes).toEqual(["PDN", "BOE", "LOT"]);
});
