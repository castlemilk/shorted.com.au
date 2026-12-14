/** @jest-environment-options {"url":"https://shorted.com.au/shorts/BHP?foo=bar"} */
import {
  trackCheckoutStart,
  trackDigestSubscribe,
  trackGateCtaClick,
  trackGateHit,
  trackPricingView,
  trackPurchaseComplete,
} from "../funnel-analytics";

describe("funnel-analytics", () => {
  afterEach(() => {
    delete window.gtag;
  });

  it("emits low-cardinality gate, digest, checkout and purchase events without PII", () => {
    const gtag = jest.fn();
    window.gtag = gtag;

    trackGateHit("backtest_export", "signin", "/strategies/short-backtest?code=BHP");
    trackGateCtaClick("backtest_export", "signin", "signin", "/strategies/short-backtest");
    trackDigestSubscribe("pulse", "subscribed");
    trackPricingView(true);
    trackCheckoutStart({
      tier: "premium",
      source: "funnel_gate",
      feature: "backtest_export",
      pathname: "/strategies/short-backtest",
    });
    trackPurchaseComplete({
      tier: "premium",
      confirmed: true,
      transactionId: "cs_test_123",
    });

    expect(gtag).toHaveBeenNthCalledWith(1, "event", "funnel_gate_hit", {
      feature: "backtest_export",
      gate: "signin",
      surface: "/strategies/*",
    });
    expect(gtag).toHaveBeenNthCalledWith(2, "event", "funnel_gate_cta", {
      feature: "backtest_export",
      gate: "signin",
      action: "signin",
      surface: "/strategies/*",
    });
    expect(gtag).toHaveBeenNthCalledWith(3, "event", "digest_subscribe", {
      source: "pulse",
      status: "subscribed",
      surface: "/shorts/*",
    });
    expect(gtag).toHaveBeenNthCalledWith(4, "event", "view_pricing", {
      surface: "/pricing",
      canceled: true,
    });
    expect(gtag).toHaveBeenNthCalledWith(5, "event", "begin_checkout", {
      currency: "AUD",
      tier: "premium",
      source: "funnel_gate",
      feature: "backtest_export",
      surface: "/strategies/*",
    });
    expect(gtag).toHaveBeenNthCalledWith(6, "event", "purchase", {
      currency: "AUD",
      value: 4,
      tier: "premium",
      confirmed: true,
      transaction_id: "cs_test_123",
    });
    expect(JSON.stringify(gtag.mock.calls)).not.toContain("BHP");
    expect(JSON.stringify(gtag.mock.calls)).not.toContain("foo=bar");
  });
});
