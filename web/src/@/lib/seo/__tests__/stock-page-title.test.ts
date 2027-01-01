import { describe, expect, it } from "@jest/globals";
import { STOCK_PAGE_TITLE_MAX, stockPageTitle } from "../stock-page-title";

describe("stockPageTitle", () => {
  it("keeps the exchange-qualified parenthetical when it fits within the SERP budget", () => {
    const title = stockPageTitle("LYC", "Lynas Rare Earths", "17.00");
    expect(title).toBe("LYC Short Interest: 17.00% (Lynas Rare Earths, ASX)");
    expect(title.length).toBeLessThanOrEqual(STOCK_PAGE_TITLE_MAX);
  });

  it("omits ', ASX' first when the company name is slightly too long", () => {
    const title = stockPageTitle("PLS", "Pilbara Minerals Limited", "13.08");
    expect(title).toBe("PLS Short Interest: 13.08% (Pilbara Minerals Limited)");
    expect(title.length).toBeLessThanOrEqual(STOCK_PAGE_TITLE_MAX);
  });

  it("falls back to a concise ASX title when the company name would still truncate", () => {
    const cba = stockPageTitle("CBA", "Commonwealth Bank of Australia", "2.80");
    expect(cba).toBe("CBA Short Interest: 2.80% | ASX Short Data");
    expect(cba.length).toBeLessThanOrEqual(STOCK_PAGE_TITLE_MAX);

    const anz = stockPageTitle("ANZ", "Australia and New Zealand Banking Group", "1.45");
    expect(anz).toBe("ANZ Short Interest: 1.45% | ASX Short Data");
    expect(anz.length).toBeLessThanOrEqual(STOCK_PAGE_TITLE_MAX);
  });

  it("omits the percentage cleanly when null", () => {
    expect(stockPageTitle("ANT", "Arcadia Minerals", null)).toBe(
      "ANT Short Interest (Arcadia Minerals, ASX)",
    );
    expect(stockPageTitle("BHP", "", null)).toBe(
      "BHP Short Interest | ASX Short Position Data",
    );
  });
});
