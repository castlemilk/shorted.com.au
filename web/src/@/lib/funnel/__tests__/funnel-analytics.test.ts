/** @jest-environment-options {"url":"https://shorted.com.au/shorts/BHP?foo=bar"} */
import {
  trackCheckoutStart,
  trackDigestSubscribe,
  trackGateCtaClick,
  trackGateHit,
  trackPricingIntervalToggle,
  trackPricingPppCopy,
  trackPricingView,
  trackPurchaseComplete,
  trackResearchCaptureCta,
  trackResearchCaptureShown,
} from "../funnel-analytics";

describe("funnel-analytics", () => {
  const originalSendBeacon = navigator.sendBeacon;

  afterEach(() => {
    delete window.gtag;
    Object.defineProperty(navigator, "sendBeacon", {
      value: originalSendBeacon,
      configurable: true,
      writable: true,
    });
  });

  it("emits low-cardinality gate, digest, checkout and purchase events to GA4, Flaggr and first-party beacon without PII", () => {
    const gtag = jest.fn();
    window.gtag = gtag;

    const sendBeacon = jest.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", {
      value: sendBeacon,
      configurable: true,
      writable: true,
    });

    const flaggrEvents: Array<{ name: string; properties?: Record<string, unknown> }> = [];
    const flaggrConversions: Array<{ name: string; value?: number }> = [];
    const onFlaggrEvent = (e: Event) => {
      flaggrEvents.push((e as CustomEvent).detail);
    };
    const onFlaggrConversion = (e: Event) => {
      flaggrConversions.push((e as CustomEvent).detail);
    };
    window.addEventListener("flaggr:event", onFlaggrEvent);
    window.addEventListener("flaggr:conversion", onFlaggrConversion);

    try {
      trackGateHit("backtest_export", "signin", "/strategies/short-backtest?code=BHP");
      trackGateCtaClick("backtest_export", "signin", "signin", "/strategies/short-backtest");
      trackDigestSubscribe("pulse", "subscribed");
      trackPricingView(true);
      trackPricingIntervalToggle("year");
      trackPricingPppCopy("GLOBAL40");
      trackResearchCaptureShown(4);
      trackResearchCaptureCta("signup");
      trackCheckoutStart({
        tier: "premium",
        interval: "year",
        source: "funnel_gate",
        feature: "backtest_export",
        pathname: "/strategies/short-backtest",
      });
      trackPurchaseComplete({
        tier: "premium",
        interval: "year",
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
      expect(gtag).toHaveBeenNthCalledWith(5, "event", "pricing_interval_toggle", {
        interval: "year",
        surface: "/pricing",
      });
      expect(gtag).toHaveBeenNthCalledWith(6, "event", "pricing_ppp_copy", {
        source: "global40",
        surface: "/pricing",
      });
      expect(gtag).toHaveBeenNthCalledWith(7, "event", "research_capture_shown", {
        source: "research_session",
        surface: "/shorts/*",
        stocks_viewed: 4,
      });
      expect(gtag).toHaveBeenNthCalledWith(8, "event", "research_capture_cta", {
        source: "research_session",
        action: "signup",
        surface: "/shorts/*",
      });
      expect(gtag).toHaveBeenNthCalledWith(9, "event", "begin_checkout", {
        currency: "AUD",
        tier: "premium",
        interval: "year",
        source: "funnel_gate",
        feature: "backtest_export",
        surface: "/strategies/*",
      });
      expect(gtag).toHaveBeenNthCalledWith(10, "event", "purchase", {
        currency: "AUD",
        value: 36,
        tier: "premium",
        interval: "year",
        confirmed: true,
        transaction_id: "cs_test_123",
      });

      expect(flaggrEvents.map((e) => e.name)).toEqual([
        "funnel_gate_hit",
        "funnel_gate_cta",
        "digest_subscribe",
        "view_pricing",
        "pricing_interval_toggle",
        "pricing_ppp_copy",
        "research_capture_shown",
        "research_capture_cta",
        "begin_checkout",
        "purchase",
      ]);
      expect(flaggrConversions).toEqual([
        { name: "digest_subscribe" },
        { name: "begin_checkout", value: 36 },
        { name: "purchase", value: 36 },
      ]);
      expect(sendBeacon).toHaveBeenCalledTimes(10);
      expect(sendBeacon).toHaveBeenCalledWith(
        "/api/analytics/funnel",
        expect.any(Blob),
      );

      expect(JSON.stringify(gtag.mock.calls)).not.toContain("BHP");
      expect(JSON.stringify(gtag.mock.calls)).not.toContain("foo=bar");
      expect(JSON.stringify(flaggrEvents)).not.toContain("cs_test_123");
      expect(JSON.stringify(flaggrEvents)).not.toContain("BHP");
    } finally {
      window.removeEventListener("flaggr:event", onFlaggrEvent);
      window.removeEventListener("flaggr:conversion", onFlaggrConversion);
    }
  });
});
