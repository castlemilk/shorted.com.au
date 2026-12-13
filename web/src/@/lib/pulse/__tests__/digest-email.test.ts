import { buildPulseDigest } from "../digest";
import { renderPulseDigestEmail, wrapShortedEmailShell } from "../digest-email";

describe("renderPulseDigestEmail", () => {
  it("renders dark Shorted email shell, body fragment, plain text, and passing QA checks", () => {
    const digest = buildPulseDigest({
      asOfIso: "2026-12-08T00:00:00Z",
      gainers: [
        { productCode: "PLS", name: "Pilbara Minerals", latestShortPosition: 16.4, change: 1.25 },
      ],
      losers: [
        { productCode: "BOE", name: "Boss Energy", latestShortPosition: 11.9, change: -1.4 },
      ],
      battlegrounds: [
        {
          code: "LTR",
          name: "Liontown & Co",
          shortPct: 11.2,
          shortPctChange4w: 0.7,
          daysToCover: 6.8,
          squeezeScore: 81,
        },
      ],
      sectors: [
        { name: "Materials", avgShortPercent: 3.1, stockCount: 120 },
      ],
    });

    const rendered = renderPulseDigestEmail(digest);

    expect(rendered.subject).toContain("PLS");
    expect(rendered.subject).toContain("2026-12-08");
    expect(rendered.bodyHtml).not.toContain("<!doctype html>");
    expect(rendered.bodyHtml).toContain("Liontown &amp; Co");
    expect(rendered.html).toContain("<!doctype html>");
    expect(rendered.html).toContain("Gamma Systems Pty Ltd");
    expect(rendered.html).toContain("https://shorted.com.au/unsubscribe?t=");
    expect(rendered.html).toContain("https://shorted.com.au/calculators?tab=dislocation");
    expect(rendered.html).toContain("#0d0d0d");
    expect(rendered.html).toContain("#e8deb5");
    expect(rendered.html).toContain("#ffac4d");
    expect(rendered.bodyHtml).toContain("Top Build");
    expect(rendered.bodyHtml).toContain("Top Cover");
    expect(rendered.bodyHtml).toContain("+0.7pp 4w");
    expect(rendered.text).toContain("Unsubscribe: https://shorted.com.au/unsubscribe?t=");
    expect(rendered.byteLength).toBeLessThan(35_000);
    expect(rendered.checks.every((c) => c.ok)).toBe(true);
  });

  it("wraps any existing broadcast body cleanly for admin preview", () => {
    const wrapped = wrapShortedEmailShell({
      title: "Weekly Report <W49>",
      bodyHtml: "<p>Hello subscribers</p>",
      unsubscribeUrl: "https://shorted.com.au/unsubscribe?t=abc",
    });

    expect(wrapped).toContain("Weekly Report &lt;W49&gt;");
    expect(wrapped).toContain("<p>Hello subscribers</p>");
    expect(wrapped).toContain("https://shorted.com.au/unsubscribe?t=abc");
    expect(wrapped).toContain("shorted.com.au/email/logo.png");
  });
});
