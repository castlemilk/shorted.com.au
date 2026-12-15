import {
  PPP_DISCOUNT_PERCENT,
  PPP_PROMO_CODE,
  formatLocalCurrencyEstimate,
  resolveGeoPricing,
} from "../geo-pricing";

describe("geo-pricing", () => {
  it("returns native AUD with no overrides for Australia or missing headers", () => {
    expect(resolveGeoPricing("AU")).toEqual({
      countryCode: "AU",
      localCurrency: null,
      pppOffer: null,
    });
    expect(resolveGeoPricing(null)).toEqual({
      countryCode: null,
      localCurrency: null,
      pppOffer: null,
    });
    expect(resolveGeoPricing("XX")).toEqual({
      countryCode: null,
      localCurrency: null,
      pppOffer: null,
    });
  });

  it("provides local currency estimates for Tier-1 international visitors without PPP discount", () => {
    const us = resolveGeoPricing("us");
    expect(us.countryCode).toBe("US");
    expect(us.localCurrency?.code).toBe("USD");
    expect(us.pppOffer).toBeNull();
    expect(formatLocalCurrencyEstimate(300, us.localCurrency!)).toBe("~US$1.95");

    const de = resolveGeoPricing("DE");
    expect(de.localCurrency?.code).toBe("EUR");
    expect(de.pppOffer).toBeNull();
  });

  it("provides respectful PPP promo banner metadata for emerging markets", () => {
    const india = resolveGeoPricing("IN");
    expect(india.countryCode).toBe("IN");
    expect(india.pppOffer).toEqual({
      countryCode: "IN",
      countryName: "India",
      promoCode: PPP_PROMO_CODE,
      discountPercent: PPP_DISCOUNT_PERCENT,
    });
  });
});
