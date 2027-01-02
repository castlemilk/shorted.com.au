import type { HomeRow } from "~/@/lib/uplift/home-shorts";
import { THEMES } from "~/@/lib/themes/registry";
import { companiesFor, startGroups, termGroups, topSentence } from "../search/find";
import { FIND_THEMES } from "../search/themes";

const row = (rank: number, code: string, name: string, pct: number, change: number | null = null) =>
  ({ rank, code, name, pct, change }) as HomeRow;
const start = {
  ranked: [row(1, "LOT", "Lotus Resources", 17), row(2, "LYC", "Lynas Rare Earths", 16.9), row(3, "PDN", "Paladin Energy", 14)],
  themes: FIND_THEMES,
};
const names = (term: string, stocks: { productCode: string; name: string }[] = []) => {
  const companies = companiesFor(term, { stocks, current: stocks.length > 0 }, start);
  return termGroups({ term, companies, start, pages: [], waiting: false }).map(({ title }) => title);
};

test("themes are named as in a sentence", () => {
  const named = Object.fromEntries(FIND_THEMES.map(({ slug, name }) => [slug, name]));
  expect(named).toMatchObject({
    "rare-earths": "Rare earths",
    "ai-data-centres": "AI & data centres",
    "reits-property": "A-REITs & property",
    "energy-oil-gas": "Energy & oil/gas",
  });
  expect(FIND_THEMES).toHaveLength(Object.keys(THEMES).length);
});

test("a name of an industry leads with the industry, and a code with its company", () => {
  expect(names("uranium")).toEqual(["Industry", "Most shorted in uranium", "More"]);
  expect(names("lyn")).toEqual(["Companies", "Industry", "More"]);
  // Gold is an industry, and GOLD would be a code.
  expect(names("gold", [{ productCode: "GOLD", name: "A gold fund" }])[0]).toBe("Companies");
  // Two letters are too few to mean an industry.
  expect(names("ur")).toEqual(["More"]);
});

test("until the service answers, only what fits is kept of the last answer", () => {
  const stocks = [
    { productCode: "PLS", name: "PLS GROUP LIMITED", percentageShorted: 12 },
    { productCode: "PMV", name: "PREMIER INVESTMENTS", percentageShorted: 1 },
  ];
  const codes = (term: string, current: boolean) => companiesFor(term, { stocks, current }, start).map(({ code }) => code);
  expect(codes("p", false)).toEqual(["PDN", "PLS", "PMV"]);
  expect(codes("pl", false)).toEqual(["PLS"]);
  expect(codes("pmv", false)).toEqual(["PMV"]);
  // The service's own order stands.
  expect(codes("p", true)).toEqual(["PLS", "PMV"]);
});

test("nothing is said of a ranking that did not come", () => {
  expect(topSentence(0)).toBe("");
  expect(topSentence(6)).toBe("Six of the 20 most shorted");
  const groups = startGroups({ start: { ranked: [], themes: [] }, recent: [], mine: [], pages: [] });
  expect(groups.map(({ title }) => title)).toEqual(["Go to"]);
});
