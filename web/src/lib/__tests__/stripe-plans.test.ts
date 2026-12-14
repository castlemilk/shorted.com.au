import {
  resolveCheckoutPriceId,
  validateConfiguredCheckoutPrices,
  validateCheckoutPriceForTier,
} from "../stripe-plans";

describe("stripe checkout plan resolution", () => {
  it("defaults missing tier to the Premium price", () => {
    expect(
      resolveCheckoutPriceId(undefined, {
        STRIPE_PREMIUM_PRICE_ID: " price_premium ",
      })
    ).toEqual({
      ok: true,
      tier: "premium",
      priceId: "price_premium",
    });
  });

  it("falls back to the legacy Pro env for older Premium deployments", () => {
    expect(
      resolveCheckoutPriceId("premium", {
        STRIPE_PRO_PRICE_ID: "price_legacy_premium",
      })
    ).toEqual({
      ok: true,
      tier: "premium",
      priceId: "price_legacy_premium",
    });
  });

  it("prefers the dedicated Premium price over legacy Pro when both are set", () => {
    expect(
      resolveCheckoutPriceId("premium", {
        STRIPE_PREMIUM_PRICE_ID: "price_premium",
        STRIPE_PRO_PRICE_ID: "price_legacy_pro",
      })
    ).toEqual({
      ok: true,
      tier: "premium",
      priceId: "price_premium",
    });
  });

  it("resolves API Access only from the dedicated API price env var", () => {
    expect(
      resolveCheckoutPriceId("api_access", {
        STRIPE_PRO_PRICE_ID: "price_premium",
        STRIPE_PREMIUM_PRICE_ID: "price_legacy_premium",
      })
    ).toEqual({
      ok: false,
      tier: "api_access",
      status: 500,
      errorType: "price_not_configured",
      message: "API Access pricing is not configured",
    });
  });

  it("resolves annual Premium and API Access prices only from their dedicated env vars", () => {
    expect(
      resolveCheckoutPriceId(
        "premium",
        { STRIPE_PREMIUM_ANNUAL_PRICE_ID: "price_premium_annual" },
        "year",
      ),
    ).toEqual({
      ok: true,
      tier: "premium",
      priceId: "price_premium_annual",
    });

    expect(
      resolveCheckoutPriceId(
        "premium",
        { STRIPE_PREMIUM_PRICE_ID: "price_premium_monthly" },
        "year",
      ),
    ).toEqual({
      ok: false,
      tier: "premium",
      status: 500,
      errorType: "price_not_configured",
      message: "Premium annual pricing is not configured",
    });

    expect(
      resolveCheckoutPriceId(
        "api_access",
        { STRIPE_API_ACCESS_ANNUAL_PRICE_ID: "price_api_annual" },
        "annual",
      ),
    ).toEqual({
      ok: true,
      tier: "api_access",
      priceId: "price_api_annual",
    });
  });

  it("validates annual Stripe prices against expected yearly amounts and interval", () => {
    expect(
      validateCheckoutPriceForTier(
        "premium",
        {
          active: true,
          unit_amount: 3600,
          currency: "aud",
          recurring: { interval: "year" },
        },
        "year",
      ),
    ).toEqual({ ok: true });

    expect(
      validateCheckoutPriceForTier(
        "premium",
        {
          active: true,
          unit_amount: 400,
          currency: "aud",
          recurring: { interval: "month" },
        },
        "year",
      ),
    ).toEqual({
      ok: false,
      errorType: "price_mismatch",
      message: "Premium pricing is misconfigured",
    });
  });

  it("rejects unsupported tiers", () => {
    expect(resolveCheckoutPriceId("enterprise_api", {})).toEqual({
      ok: false,
      tier: "unknown",
      status: 400,
      errorType: "unsupported_tier",
      message: "Unsupported subscription tier",
    });
  });

  it("accepts the expected Premium Stripe price shape", () => {
    expect(
      validateCheckoutPriceForTier("premium", {
        active: true,
        unit_amount: 400,
        currency: "AUD",
        recurring: { interval: "month" },
      })
    ).toEqual({ ok: true });
  });

  it("rejects a Premium price that points at the API Access amount", () => {
    expect(
      validateCheckoutPriceForTier("premium", {
        active: true,
        unit_amount: 2000,
        currency: "aud",
        recurring: { interval: "month" },
      })
    ).toEqual({
      ok: false,
      errorType: "price_mismatch",
      message: "Premium pricing is misconfigured",
    });
  });

  it("preflights the configured Premium Stripe price before release", async () => {
    const retrievePrice = jest.fn().mockResolvedValue({
      active: true,
      unit_amount: 400,
      currency: "aud",
      recurring: { interval: "month" },
    });

    await expect(
      validateConfiguredCheckoutPrices({
        env: { STRIPE_PRO_PRICE_ID: "price_premium" },
        retrievePrice,
      })
    ).resolves.toEqual([
      {
        ok: true,
        tier: "premium",
        priceId: "price_premium",
        envName: "STRIPE_PRO_PRICE_ID",
      },
      {
        ok: true,
        tier: "api_access",
        skipped: true,
        reason: "price_not_configured",
      },
    ]);
    expect(retrievePrice).toHaveBeenCalledWith("price_premium");
  });

  it("reports a misconfigured Premium Stripe price during preflight", async () => {
    const retrievePrice = jest.fn().mockResolvedValue({
      active: true,
      unit_amount: 2000,
      currency: "aud",
      recurring: { interval: "month" },
    });

    await expect(
      validateConfiguredCheckoutPrices({
        env: { STRIPE_PRO_PRICE_ID: "price_premium" },
        retrievePrice,
      })
    ).resolves.toEqual([
      {
        ok: false,
        tier: "premium",
        priceId: "price_premium",
        envName: "STRIPE_PRO_PRICE_ID",
        errorType: "price_mismatch",
        message: "Premium pricing is misconfigured",
      },
      {
        ok: true,
        tier: "api_access",
        skipped: true,
        reason: "price_not_configured",
      },
    ]);
  });

  it("fails preflight when the required Premium price is missing", async () => {
    await expect(
      validateConfiguredCheckoutPrices({
        env: {},
        retrievePrice: jest.fn(),
      })
    ).resolves.toContainEqual({
      ok: false,
      tier: "premium",
      errorType: "price_not_configured",
      message: "Premium pricing is not configured",
    });
  });
});
