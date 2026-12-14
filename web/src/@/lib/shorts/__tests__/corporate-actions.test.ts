import {
  evaluatePairComparisonCaveats,
  evaluateShortComparisonWindow,
  findCorporateActionForCode,
  isDeferredSettlementCode,
} from "../corporate-actions";

describe("corporate-actions registry and comparison guards", () => {
  test("detects ASX 5-character deferred-settlement codes", () => {
    expect(isDeferredSettlementCode("ZIPDC")).toBe(true);
    expect(isDeferredSettlementCode("bhpda")).toBe(true);
    expect(isDeferredSettlementCode("ZIP")).toBe(false);
    expect(isDeferredSettlementCode("BHP")).toBe(false);
    expect(isDeferredSettlementCode("AB12")).toBe(false);
  });

  test("excludes deferred-settlement codes even outside explicit registry entries", () => {
    const verdict = evaluateShortComparisonWindow({
      code: "XYZDC",
      firstTimestamp: "2026-12-01T00:00:00Z",
      lastTimestamp: "2026-12-08T00:00:00Z",
    });
    expect(verdict.comparable).toBe(false);
    expect(verdict.reason).toBe("deferred-settlement");
    expect(verdict.note).toMatch(/deferred-settlement/i);
  });

  test("finds ZIP consolidation event during and within 14 days after resumption", () => {
    expect(findCorporateActionForCode("ZIP", "2026-11-30")?.id).toBe(
      "asx-1334-26-11-zip-consolidation",
    );
    expect(findCorporateActionForCode("ZIP", "2026-12-10")?.id).toBe(
      "asx-1334-26-11-zip-consolidation",
    );
    expect(findCorporateActionForCode("ZIP", "2027-01-15")).toBeNull();
  });

  test("flags date-mismatch and corporate-action caveats for side-by-side pairs", () => {
    const caveats = evaluatePairComparisonCaveats({
      codeA: "ZIP",
      dateA: "2026-12-07",
      codeB: "BHP",
      dateB: "2026-12-01",
    });
    expect(caveats.map((c) => c.kind)).toEqual([
      "date-mismatch",
      "corporate-action",
    ]);
    expect(caveats[0]?.message).toContain("2026-12-07");
    expect(caveats[0]?.message).toContain("2026-12-01");
    expect(caveats[1]?.sourceLabel).toBe("ASX Notice 1334.26.11");
  });

  test("returns no caveats for aligned normal securities", () => {
    expect(
      evaluatePairComparisonCaveats({
        codeA: "BHP",
        dateA: "2026-12-07",
        codeB: "CBA",
        dateB: "2026-12-07",
      }),
    ).toEqual([]);
  });
});
