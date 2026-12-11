import {
  hasStockPage,
  isLinkableStockCode,
  isValidStockCode,
} from "../stock-code";

describe("stock-code guards", () => {
  it("accepts valid 3- and 4-char ASX tickers", () => {
    for (const code of ["BHP", "CBA", "DRO", "4DX", "ZIP", "BOE", "FMG", "A2M"]) {
      expect(isValidStockCode(code)).toBe(true);
      expect(hasStockPage(code)).toBe(true);
      expect(isLinkableStockCode(code)).toBe(true);
    }
  });

  it("rejects 2-char and 5-char codes from linkable stock pages", () => {
    for (const code of ["AI", "EV", "US", "SGLLV", "ATBHQ", "MARKET"]) {
      expect(isLinkableStockCode(code)).toBe(false);
    }
  });

  it("rejects common English stop words and non-ASX macro acronyms", () => {
    for (const token of [
      "NEW",
      "BUY",
      "SELL",
      "RBA",
      "CPI",
      "GDP",
      "ETF",
      "IPO",
      "FED",
      "ASIC",
      "APRA",
      "NVDA",
      "TSLA",
      "AAPL",
      "USD",
      "AUD",
      "OIL",
      "GAS",
    ]) {
      expect(isLinkableStockCode(token)).toBe(false);
      expect(isLinkableStockCode(token.toLowerCase())).toBe(false);
    }
  });

  it("handles null, undefined, and whitespace cleanly", () => {
    expect(isLinkableStockCode(null)).toBe(false);
    expect(isLinkableStockCode(undefined)).toBe(false);
    expect(isLinkableStockCode("   ")).toBe(false);
    expect(isLinkableStockCode(" bhp ")).toBe(true);
  });
});
