import { EMPTY_FILTERS, getActiveFilterDescriptions, type FilterState } from "~/app/screener/screener-filters";
import { MAIN_RANGES, MORE_RANGES, activeFilters, sameFilters, withoutFilter } from "../screener-fields";

const squeeze: FilterState = { ...EMPTY_FILTERS, shortPctMin: 8, shortPctChangeMax: -0.5, hasDirectorBuys: true };

describe("the filters that are on", () => {
  it("names each end of a range on its own", () => {
    expect(activeFilters(squeeze).map(({ label, value }) => `${label} ${value}`)).toEqual([
      "Short interest above 8%",
      "Short change below −0.5 pp",
      "Directors bought recently",
    ]);
    expect(activeFilters({ ...EMPTY_FILTERS, marketCapMax: 5e8, netDirectorBuyMin: -50_000 })).toEqual([
      { key: "marketCapMax", label: "Market value", value: "below $500M" },
      { key: "netDirectorBuyMin", label: "Director buying", value: "above −$50K" },
    ]);
  });

  it("leaves out none that the current screener names", () => {
    const all: FilterState = { industries: ["Energy", "Banks", "Materials"], hasDirectorBuys: true };
    for (const { key } of [...MAIN_RANGES, ...MORE_RANGES]) {
      all[`${key}Min`] = 0;
      all[`${key}Max`] = 1;
    }
    expect(activeFilters(all)).toHaveLength(getActiveFilterDescriptions(all).length);
    expect(activeFilters(all)).toHaveLength(20);
  });

  it("takes one off and keeps the rest", () => {
    const left = withoutFilter(squeeze, "shortPctMin");
    expect(activeFilters(left).map(({ key }) => key)).toEqual(["shortPctChangeMax", "hasDirectorBuys"]);
    expect(withoutFilter(squeeze, "hasDirectorBuys").hasDirectorBuys).toBe(false);
    expect(withoutFilter({ ...squeeze, industries: ["Energy"] }, "industries").industries).toEqual([]);
  });

  it("knows two sets that ask for the same stocks", () => {
    expect(sameFilters(squeeze, { ...squeeze, peRatioMin: undefined })).toBe(true);
    expect(sameFilters({ ...squeeze, industries: ["A", "B"] }, { ...squeeze, industries: ["B", "A"] })).toBe(true);
    expect(sameFilters(squeeze, { ...squeeze, shortPctMin: 9 })).toBe(false);
  });
});
