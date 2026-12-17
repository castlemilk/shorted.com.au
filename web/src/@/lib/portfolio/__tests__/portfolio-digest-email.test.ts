import { renderPortfolioDigestEmail } from "../portfolio-digest-email";
import {
  REGISTER_ACTIVITY_CAVEAT,
  type HoldingShortExposure,
  type PortfolioRegisterActivityItem,
} from "~/app/portfolio/components/portfolio-short-brief";
import { filterRegisterActivityForSymbols } from "~/server/portfolio-register-activity";

describe("renderPortfolioDigestEmail", () => {
  const sampleHoldings: HoldingShortExposure[] = [
    {
      symbol: "PLS",
      shares: 2500,
      marketValue: 9700,
      shortPct: 16.9,
      change30dPp: 1.45,
      asOfDate: "2026-12-12",
    },
    {
      symbol: "BHP",
      shares: 300,
      marketValue: 13200,
      shortPct: 0.85,
      change30dPp: -0.35,
      asOfDate: "2026-12-12",
    },
    {
      symbol: "NEW",
      shares: 1000,
      marketValue: 1500,
      shortPct: null,
      change30dPp: null,
      asOfDate: null,
    },
  ];

  it("renders Melbourne Terminal HTML and plain text with working unsubscribe and truthful missing data", () => {
    const rendered = renderPortfolioDigestEmail(sampleHoldings, {
      recipientName: "Alex",
      siteUrl: "https://shorted.com.au",
      unsubscribeUrl: "https://shorted.com.au/alerts?tab=digest",
    });

    expect(rendered.subject).toContain("PLS +1.4pp");
    expect(rendered.html).toContain("Hi Alex");
    expect(rendered.html).toContain("https://shorted.com.au/shorts/PLS");
    expect(rendered.html).toContain("Rising Short Pressure Watch");
    expect(rendered.html).toContain("Unavailable");
    expect(rendered.html).toContain("Unsubscribe");
    expect(rendered.text).toContain("Unsubscribe: https://shorted.com.au/alerts?tab=digest");
    expect(rendered.text).toContain("- NEW (1,000 sh): Unavailable");
    expect(rendered.byteLength).toBeLessThan(100_000);
    expect(rendered.checks.every((c) => c.ok)).toBe(true);
  });

  it("renders calm green notice when no holdings have rising short pressure", () => {
    const calm = renderPortfolioDigestEmail([
      {
        symbol: "CBA",
        shares: 100,
        marketValue: 14000,
        shortPct: 0.4,
        change30dPp: -0.1,
        asOfDate: "2026-12-12",
      },
    ]);

    expect(calm.html).toContain("Quiet week on shorts");
    expect(calm.subject).toContain("0.40% weighted exposure");
    expect(calm.html).not.toContain("Parliamentary Register Activity");
    expect(calm.text).not.toContain("Parliamentary Register Activity");
    expect(calm.checks.every((c) => c.ok)).toBe(true);
  });

  it("renders Parliamentary Register Activity with Editorial Rule 5 caveat and zero banned words when provided", () => {
    const registerActivity: PortfolioRegisterActivityItem[] = [
      {
        stockCode: "PLS",
        politicianName: "Alex Member",
        politicianSlug: "alex-member",
        partyAb: "ALP",
        eventKind: "added",
        eventDate: "2026-12-10",
        sourceUrl: "https://www.aph.gov.au/Register/48p/AM/Member_48P.pdf",
      },
      {
        stockCode: "BHP",
        politicianName: "Blair Senator",
        politicianSlug: "blair-senator",
        partyAb: "LP",
        eventKind: "removed",
        eventDate: "2026-12-09",
        sourceUrl: "javascript:alert(1)",
      },
    ];

    const rendered = renderPortfolioDigestEmail(sampleHoldings, {
      recipientName: "Alex",
      siteUrl: "https://shorted.com.au",
      unsubscribeUrl: "https://shorted.com.au/alerts?tab=digest",
      registerActivity,
    });

    expect(rendered.html).toContain("Parliamentary Register Activity");
    expect(rendered.html).toContain("Added to register");
    expect(rendered.html).toContain("Removed from register");
    expect(rendered.html).toContain("https://shorted.com.au/politicians/alex-member");
    expect(rendered.html).toContain("https://www.aph.gov.au/Register/48p/AM/Member_48P.pdf");
    expect(rendered.html).not.toContain("javascript:alert");
    expect(rendered.html).toContain(REGISTER_ACTIVITY_CAVEAT);

    expect(rendered.text).toContain("Parliamentary Register Activity:");
    expect(rendered.text).toContain(
      "- PLS: Added to register — Alex Member (ALP) on 2026-12-10",
    );
    expect(rendered.text).toContain(
      "- BHP: Removed from register — Blair Senator (LP) on 2026-12-09",
    );
    expect(rendered.text).toContain(REGISTER_ACTIVITY_CAVEAT);
    expect(rendered.text).not.toContain("javascript:alert");

    // Extract the plain-text register activity block and assert zero banned
    // words appear in the event lines/heading (excluding the disclaimer's own
    // negation of "value").
    const blockStart = rendered.bodyText.indexOf("Parliamentary Register Activity:");
    const blockEnd = rendered.bodyText.indexOf("\n\nLive Portfolio:", blockStart);
    const registerBlock = rendered.bodyText.slice(blockStart, blockEnd);
    const registerBlockNoCaveat = registerBlock.replace(REGISTER_ACTIVITY_CAVEAT, "");
    expect(registerBlockNoCaveat).not.toMatch(
      /\b(trade|traded|trades|trading|bought|sold|profit|profited|value|worth|stake|insider)\b/i,
    );
    expect(rendered.checks.every((c) => c.ok)).toBe(true);
  });

  it("filters and deduplicates register activity by portfolio holding symbols", () => {
    const feed: PortfolioRegisterActivityItem[] = [
      {
        stockCode: "BHP",
        politicianName: "Alex Member",
        politicianSlug: "alex-member",
        partyAb: "ALP",
        eventKind: "added",
        eventDate: "2026-12-05",
      },
      {
        stockCode: "BHP",
        politicianName: "Alex Member",
        politicianSlug: "alex-member",
        partyAb: "ALP",
        eventKind: "added",
        eventDate: "2026-12-05",
      },
      {
        stockCode: "CBA",
        politicianName: "Other Member",
        politicianSlug: "other-member",
        partyAb: "LP",
        eventKind: "removed",
        eventDate: "2026-12-11",
      },
      {
        stockCode: "PLS",
        politicianName: "Blair Senator",
        politicianSlug: "blair-senator",
        partyAb: "LP",
        eventKind: "removed",
        eventDate: "2026-12-10",
      },
    ];

    const matched = filterRegisterActivityForSymbols(feed, ["bhp", "PLS"]);
    expect(matched).toHaveLength(2);
    expect(matched.map((m) => m.stockCode)).toEqual(["PLS", "BHP"]);
  });
});
