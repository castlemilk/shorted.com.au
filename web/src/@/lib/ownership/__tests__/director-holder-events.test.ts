import {
  DEFAULT_DIRECTOR_EVENT_FILTERS,
  INTEREST_MEASURE_DEFINITIONS,
  SHORT_DISCLOSURE_BOUNDARY_NOTE,
  buildDirectorEventsCsv,
  classifyMarketChannel,
  filterDirectorEvents,
  normalizeDirectorTrades,
  summarizeDirectorEvents,
  type RawDirectorTrade,
} from "../director-holder-events";

describe("director-holder-events", () => {
  const sampleTrades: RawDirectorTrade[] = [
    {
      id: "1",
      stockCode: "bhp",
      directorName: "Jane Smith",
      tradeType: "buy",
      sharesTraded: BigInt(2500),
      pricePerShare: 41.2,
      totalValue: 103000,
      tradeDate: "2026-10-20",
      securityClass: "Ordinary shares",
      changeDescription: "On-market purchase",
      announcementUrl: "https://www.asx.com.au/doc/1",
    },
    {
      id: "2",
      stockCode: "BHP",
      directorName: "Alex Mercer",
      tradeType: "exercise_options",
      sharesTraded: 5000,
      pricePerShare: 0,
      totalValue: 0,
      tradeDate: "2026-10-05",
      securityClass: "Performance rights",
      changeDescription: "Vesting of performance rights",
    },
    {
      id: "3",
      stockCode: "BHP",
      directorName: "Jane Smith",
      tradeType: "sell",
      sharesTraded: 1000,
      pricePerShare: 40.5,
      totalValue: 40500,
      tradeDate: "2026-06-01",
      securityClass: "Ordinary shares",
      changeDescription: "Off-market transfer",
      announcementUrl: "https://www.asx.com.au/doc/3",
    },
    {
      id: "4",
      stockCode: "BHP",
      directorName: "=EVIL(director)",
      tradeType: "buy",
      sharesTraded: 0,
      pricePerShare: undefined,
      totalValue: undefined,
      tradeDate: "2026-10-18",
      changeDescription: "+cmd|' /C calc'!A0",
    },
  ];

  it("classifies execution channels conservatively without fabricating on-market trades", () => {
    expect(classifyMarketChannel("buy", "On-market acquisition")).toBe("on_market");
    expect(classifyMarketChannel("sell", "Off-market transfer to family trust")).toBe("off_market");
    expect(classifyMarketChannel("buy", "DRP allotment")).toBe("off_market");
    expect(classifyMarketChannel("exercise_options", "Conversion of options")).toBe("options_or_grant");
    expect(classifyMarketChannel("other", "Performance rights grant")).toBe("options_or_grant");
    expect(classifyMarketChannel("buy", "Change in interest")).toBe("not_stated");
  });

  it("preserves missing values as null and records uncertainty flags", () => {
    const normalized = normalizeDirectorTrades(sampleTrades);
    expect(normalized[0]?.units).toBe(2500);
    expect(normalized[0]?.marketChannel).toBe("on_market");
    expect(normalized[0]?.uncertaintyFlags).toEqual([]);

    expect(normalized[1]?.considerationAud).toBeNull();
    expect(normalized[1]?.pricePerUnitAud).toBeNull();
    expect(normalized[1]?.marketChannel).toBe("options_or_grant");
    expect(normalized[1]?.uncertaintyFlags).toEqual(
      expect.arrayContaining([
        "missing_consideration",
        "non_ordinary_instrument",
        "unlinked_filing",
      ]),
    );

    expect(normalized[3]?.units).toBeNull();
    expect(normalized[3]?.marketChannel).toBe("not_stated");
    expect(normalized[3]?.uncertaintyFlags).toEqual(
      expect.arrayContaining([
        "missing_consideration",
        "missing_units",
        "unverified_channel",
      ]),
    );
  });

  it("filters deterministically by actor, action, channel, instrument, and window", () => {
    const normalized = normalizeDirectorTrades(sampleTrades);

    expect(
      filterDirectorEvents(normalized, {
        ...DEFAULT_DIRECTOR_EVENT_FILTERS,
        actorQuery: "jane",
      }),
    ).toHaveLength(2);

    expect(
      filterDirectorEvents(normalized, {
        ...DEFAULT_DIRECTOR_EVENT_FILTERS,
        marketChannel: "on_market",
      }),
    ).toHaveLength(1);

    expect(
      filterDirectorEvents(normalized, {
        ...DEFAULT_DIRECTOR_EVENT_FILTERS,
        instrumentClass: "Performance rights",
      }),
    ).toHaveLength(1);

    expect(
      filterDirectorEvents(
        normalized,
        {
          ...DEFAULT_DIRECTOR_EVENT_FILTERS,
          dateWindow: "30d",
        },
        "2026-10-20",
      ),
    ).toHaveLength(3);
  });

  it("summarizes disclosed amounts truthfully without fabricating zero totals", () => {
    const normalized = normalizeDirectorTrades(sampleTrades);
    const summary = summarizeDirectorEvents(normalized);
    expect(summary.disclosedBuyAud).toBe(103000);
    expect(summary.disclosedSellAud).toBe(40500);
    expect(summary.onMarketCount).toBe(1);
    expect(summary.offMarketOrGrantCount).toBe(2);
    expect(summary.channelNotStatedCount).toBe(1);
    expect(summary.missingConsiderationCount).toBe(2);

    const onlyOptions = summarizeDirectorEvents([normalized[1]!]);
    expect(onlyOptions.disclosedBuyAud).toBeNull();
    expect(onlyOptions.disclosedSellAud).toBeNull();
  });

  it("keeps statutory measure definitions separate and neutralizes CSV formulas", () => {
    expect(
      INTEREST_MEASURE_DEFINITIONS.relevant_voting_interest.comparableWith,
    ).toEqual(["relevant_voting_interest"]);
    expect(
      INTEREST_MEASURE_DEFINITIONS.deemed_economic_interest.comparableWith,
    ).toEqual(["deemed_economic_interest"]);
    expect(
      INTEREST_MEASURE_DEFINITIONS.disclosed_offsetting_position.comparableWith,
    ).toEqual(["disclosed_offsetting_position"]);

    const normalized = normalizeDirectorTrades(sampleTrades);
    const csv = buildDirectorEventsCsv(
      "bhp",
      normalized,
      new Date("2026-10-21T00:00:00Z"),
    );
    expect(csv).toContain(`# boundary: ${SHORT_DISCLOSURE_BOUNDARY_NOTE}`);
    // Formula neutralization
    expect(csv).toContain("'=EVIL(director)");
    expect(csv).toContain("'+cmd|' /C calc'!A0");
    // Missing price and consideration stay empty between commas
    expect(csv).toContain("2026-10-05,Alex Mercer,exercise_options,options_or_grant,Performance rights,5000,,,");
  });
});
