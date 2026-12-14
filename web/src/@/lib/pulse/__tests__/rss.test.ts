import { buildPulseRssXml } from "../rss";

describe("buildPulseRssXml", () => {
  it("emits valid RSS 2.0 XML with self-link, categories, and corporate-action filtering", () => {
    const xml = buildPulseRssXml({
      siteUrl: "https://shorted.com.au",
      lastUpdated: "2026-12-08T00:00:00Z",
      gainers: [
        { productCode: "PLS", name: "Pilbara Minerals & Co", latestShortPosition: 16.4, change: 1.25 },
        // Deferred settlement code should be filtered out
        { productCode: "ZIPDC", name: "Zip Deferred", latestShortPosition: 9.0, change: 8.5 },
      ],
      losers: [
        { productCode: "BOE", name: "Boss Energy", latestShortPosition: 12.1, change: -1.1 },
      ],
      battlegrounds: [
        { code: "LTR", name: "Liontown", shortPct: 11.4, shortPctChange4w: 0.9, daysToCover: 7.2 },
      ],
      marketMoves: [
        {
          stockCode: "PLS",
          companyName: "Pilbara Minerals",
          headline: "Lithium rally lifts PLS > 6%",
          summary: "Spot spodumene jumped.",
          moveDate: "2026-12-08",
        },
      ],
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('href="https://shorted.com.au/pulse/rss.xml"');
    expect(xml).toContain("Pilbara Minerals &amp; Co");
    expect(xml).toContain("Lithium rally lifts PLS &gt; 6%");
    expect(xml).not.toContain("ZIPDC");
    expect(xml).toContain("<category>Short Building</category>");
    expect(xml).toContain("<category>Short Covering</category>");
    expect(xml).toContain("<category>Crowded Battleground</category>");
    expect(xml).toContain("<category>Market Catalyst</category>");
    expect(xml).toContain("pulse:gainer:2026-12-08:PLS");
  });
});
