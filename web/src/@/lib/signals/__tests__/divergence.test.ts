import {
  buildDivergenceSignals,
  divergenceRowsToCsv,
  noticeDirectionScore,
  type DirectorSummaryInput,
  type ShortSnapshotInput,
  type SubstantialNoticeInput,
} from "../divergence";

const SAMPLE_SHORTS: ShortSnapshotInput[] = [
  {
    code: "BOE",
    name: "Boss Energy Limited",
    shortPct: 14.8,
    shortChangePp: 1.9,
    daysToCover: 6.4,
  },
  {
    code: "PLS",
    name: "Pilbara Minerals Limited",
    shortPct: 9.6,
    shortChangePp: -1.4,
    daysToCover: 4.8,
  },
  {
    code: "MIN",
    name: "Mineral Resources Limited",
    shortPct: 11.2,
    shortChangePp: 2.3,
    daysToCover: 5.1,
  },
  {
    code: "LOW",
    name: "Tiny Short Co",
    shortPct: 0.8,
    shortChangePp: 0.2,
    daysToCover: 0.5,
  },
];

const SAMPLE_NOTICES: SubstantialNoticeInput[] = [
  {
    code: "BOE",
    companyName: "Boss Energy Limited",
    holder: "AustralianSuper Pty Ltd",
    holderHref: "/ownership/australiansuper",
    holderKind: "super_fund",
    event: "increased",
    votingPower: "7.42%",
    change: "+1.12 pp",
    changePp: 1.12,
    released: "2026-12-08",
    url: "https://www.asx.com.au/announcements/boe-1",
  },
  {
    code: "PLS",
    companyName: "Pilbara Minerals Limited",
    holder: "State Street Corporation",
    holderHref: "/ownership/state-street",
    holderKind: "institution",
    event: "became",
    votingPower: "5.21%",
    change: "",
    changePp: null,
    released: "2026-12-07",
    url: "https://www.asx.com.au/announcements/pls-1",
  },
  {
    code: "MIN",
    companyName: "Mineral Resources Limited",
    holder: "BlackRock Group",
    holderHref: "/ownership/blackrock",
    holderKind: "institution",
    event: "ceased",
    votingPower: "under 5%",
    change: "-1.30 pp",
    changePp: -1.3,
    released: "2026-12-06",
    url: "https://www.asx.com.au/announcements/min-1",
  },
  {
    code: "LOW",
    companyName: "Tiny Short Co",
    holder: "Vanguard",
    holderHref: null,
    holderKind: "institution",
    event: "increased",
    votingPower: "6.00%",
    change: "+0.50 pp",
    changePp: 0.5,
    released: "2026-12-05",
    url: "",
  },
];

describe("divergence signals", () => {
  it("classifies notice directions from event and fallback changePp", () => {
    expect(noticeDirectionScore({ event: "became", changePp: null })).toBe(1);
    expect(noticeDirectionScore({ event: "increased", changePp: 0.4 })).toBe(1);
    expect(noticeDirectionScore({ event: "decreased", changePp: -0.4 })).toBe(-1);
    expect(noticeDirectionScore({ event: "ceased", changePp: null })).toBe(-1);
    expect(noticeDirectionScore({ event: "changed", changePp: 0.8 })).toBe(1);
    expect(noticeDirectionScore({ event: "changed", changePp: -0.9 })).toBe(-1);
    expect(noticeDirectionScore({ event: "changed", changePp: 0.01 })).toBe(0);
  });

  it("joins shorts with notices, filters below minShortPct, and classifies all three signal kinds", () => {
    const directors = new Map<string, DirectorSummaryInput>([
      [
        "BOE",
        {
          code: "BOE",
          buyCount90d: 2,
          sellCount90d: 0,
          netBuyValueAud90d: 450_000,
          latestDate: "2026-12-04",
        },
      ],
    ]);

    const result = buildDivergenceSignals({
      shorts: SAMPLE_SHORTS,
      notices: SAMPLE_NOTICES,
      directorsByCode: directors,
      minShortPct: 2.0,
      shortAsOf: "2026-12-08",
      noticesAsOf: "2026-12-08",
    });

    expect(result.counts).toEqual({
      total: 3,
      bullishDivergence: 1,
      squeezeFuel: 1,
      bearishAlignment: 1,
    });
    expect(result.rows.map((r) => r.code)).toEqual(["BOE", "MIN", "PLS"]);

    const boe = result.rows.find((r) => r.code === "BOE")!;
    expect(boe.signal).toBe("bullish_divergence");
    expect(boe.directorActivity?.buyCount90d).toBe(2);
    expect(boe.summary).toContain("2 director buys in 90d");

    const pls = result.rows.find((r) => r.code === "PLS")!;
    expect(pls.signal).toBe("squeeze_fuel");

    const min = result.rows.find((r) => r.code === "MIN")!;
    expect(min.signal).toBe("bearish_alignment");
  });

  it("escapes CSV formula-injection characters cleanly", () => {
    const result = buildDivergenceSignals({
      shorts: [{ code: "TST", name: "=HYPERLINK(\"bad\")", shortPct: 8.5, shortChangePp: 1.0, daysToCover: 3.2 }],
      notices: [
        {
          code: "TST",
          companyName: "=HYPERLINK(\"bad\")",
          holder: "+Malicious Holder",
          holderHref: null,
          holderKind: "institution",
          event: "became",
          votingPower: "5.5%",
          change: "",
          changePp: null,
          released: "2026-12-08",
          url: "",
        },
      ],
    });
    const csv = divergenceRowsToCsv(result.rows);
    expect(csv).toContain(`"'=HYPERLINK(""bad"")"`);
    expect(csv).toContain(`"'+Malicious Holder"`);
  });
});
