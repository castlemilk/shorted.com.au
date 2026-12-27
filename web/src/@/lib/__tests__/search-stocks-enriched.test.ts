import { INDUSTRIES } from "~/@/components/search/filter-options";
import { fetchStockDetailsClient } from "@/lib/client-api";
import { searchStocks } from "~/app/actions/searchStocks";
import { clearStockDataCache, searchStocksEnriched } from "../stock-data-service";

jest.mock("~/app/actions/searchStocks", () => ({ searchStocks: jest.fn() }));
jest.mock("@/lib/client-api", () => ({ fetchStockDetailsClient: jest.fn() }));
const search = searchStocks as unknown as jest.Mock;
const details = fetchStockDetailsClient as unknown as jest.Mock;

const stock = (productCode: string, industry: string) => ({
  productCode,
  name: productCode,
  industry,
  tags: [],
  logoUrl: "",
  percentageShorted: 1,
  totalProductInIssue: 10,
  reportedShortPositions: 1,
});
const SIZES: Record<string, number> = { CBA: 250e9, BEN: 7e9, MYS: 0.4e9 };
const NO_FILTER = { industry: null, marketCap: null, tags: [] };
const realFetch = global.fetch;

beforeEach(() => {
  clearStockDataCache();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  search.mockResolvedValue({
    stocks: [stock("CBA", "Banks"), stock("BEN", "Banks"), stock("MYS", "Banks"), stock("AFG", "Financial Services")],
  });
  details.mockImplementation(async (code: string) =>
    code in SIZES ? { financialStatements: { info: { marketCap: SIZES[code] } } } : undefined,
  );
  // The prices are down in every test here.
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404, statusText: "down", json: async () => ({}) });
});
afterEach(() => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
});

const codes = async (filters = {}) =>
  (await searchStocksEnriched("bank", { ...NO_FILTER, ...filters })).map((s) => s.product_code);

test("a failed search rejects, since an empty list means that nothing matched", async () => {
  search.mockResolvedValue(null);
  await expect(codes()).rejects.toThrow("did not answer");
});

test("prices that fail do not take the matches with them", async () => {
  expect(await codes()).toEqual(["CBA", "BEN", "MYS", "AFG"]);
});

test.each([
  ["large", ["CBA"]],
  ["mid", ["BEN"]],
  ["small", ["MYS"]],
])("the size %s leaves only companies of that size", async (marketCap, expected) => {
  expect(await codes({ marketCap })).toEqual(expected);
});

test("without any size the size filter says that it failed, not that nothing matched", async () => {
  details.mockResolvedValue(undefined);
  await expect(codes({ marketCap: "large" })).rejects.toThrow("sizes did not load");
});

test("the industries on offer are the groups the ASX uses", async () => {
  expect(await codes({ industry: "Financial Services" })).toEqual(["AFG"]);
  expect(INDUSTRIES).toEqual(expect.arrayContaining(["Materials", "Banks", "Software & Services"]));
  expect(INDUSTRIES).not.toEqual(expect.arrayContaining(["Mining"]));
  expect(INDUSTRIES).toHaveLength(25);
});
