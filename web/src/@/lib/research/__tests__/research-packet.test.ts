/** @jest-environment node */
import {
  buildResearchPacket,
  formatResearchPacketCsv,
  formatResearchPacketMarkdown,
  researchPacketFileName,
  sanitizeCsvCell,
} from "../research-packet";

describe("research-packet", () => {
  const shorts = [
    { t: Date.UTC(2026, 9, 26), v: 8.12 },
    { t: Date.UTC(2026, 9, 27), v: 8.55 },
    { t: Date.UTC(2026, 9, 28), v: 9.4 },
  ];
  const prices = [
    { t: Date.UTC(2026, 9, 26), v: 42.1 },
    { t: Date.UTC(2026, 9, 28), v: 39.8 },
    { t: Date.UTC(2026, 9, 29), v: 39.5 },
  ];

  it("produces deterministic packetId across retries regardless of capturedAt", () => {
    const base = {
      code: "bhp",
      companyName: "BHP Group",
      view: "combined" as const,
      period: "6m" as const,
      anchor: {
        day: "2026-11-04",
        shorts: "2026-10-28",
        prices: "2026-11-03",
      },
      annotation: {
        note: "Short build into Q1 update",
        mark: "2026-10-28",
        indicators: ["sma20" as const],
      },
      shorts,
      prices,
    };

    const first = buildResearchPacket({
      ...base,
      capturedAt: new Date("2026-11-04T02:00:00Z"),
    });
    const second = buildResearchPacket({
      ...base,
      capturedAt: new Date("2026-11-10T05:30:00Z"),
    });

    expect(first.packetId).toBe(second.packetId);
    expect(first.contentHash).toBe(second.contentHash);
    expect(first.packetId).toMatch(/^pkt_v1_[0-9a-f]{16}$/);
    expect(first.completeness.complete).toBe(true);
    expect(first.completeness.status).toBe("complete");
    expect(first.sources.publicOnly).toBe(true);

    // Distinct timestamp semantics (#961)
    expect(first.timestamps).toEqual({
      observationFrom: "2026-10-26",
      observationTo: "2026-10-29",
      shortsAvailableThrough: "2026-10-28",
      pricesAvailableThrough: "2026-10-29",
      capturedAt: "2026-11-04T02:00:00.000Z",
    });

    // Missing cells stay null, never coerced to 0
    const oct27 = first.rows.find((r) => r.date === "2026-10-27");
    const oct28 = first.rows.find((r) => r.date === "2026-10-28");
    const oct29 = first.rows.find((r) => r.date === "2026-10-29");
    expect(oct27).toEqual({
      date: "2026-10-27",
      shortInterestPct: 8.55,
      closeAud: null,
      isMarkedDate: false,
    });
    expect(oct28?.isMarkedDate).toBe(true);
    expect(oct29).toEqual({
      date: "2026-10-29",
      shortInterestPct: null,
      closeAud: 39.5,
      isMarkedDate: false,
    });
  });

  it("never marks partial or empty packets complete", () => {
    const partial = buildResearchPacket({
      code: "BHP",
      companyName: null,
      view: "combined",
      period: "1y",
      anchor: null,
      shorts,
      prices: [],
    });
    expect(partial.completeness.status).toBe("partial");
    expect(partial.completeness.complete).toBe(false);
    expect(partial.completeness.warnings.length).toBeGreaterThan(0);

    const empty = buildResearchPacket({
      code: "BHP",
      companyName: null,
      view: "short",
      period: "1m",
      anchor: null,
      shorts: [],
      prices: [],
    });
    expect(empty.completeness.status).toBe("empty");
    expect(empty.completeness.complete).toBe(false);
    expect(empty.summary.shortInterestPct.latest).toBeNull();
  });

  it("neutralizes CSV formula injection and keeps missing cells empty", () => {
    expect(sanitizeCsvCell("=cmd|' /C calc'!A0")).toBe("'=cmd|' /C calc'!A0");
    expect(sanitizeCsvCell("+2+3")).toBe("'+2+3");
    expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(sanitizeCsvCell('Quoted, "note"')).toBe('"Quoted, ""note"""');

    const manifest = buildResearchPacket({
      code: "WBT",
      companyName: "=EVIL()",
      view: "combined",
      period: "1m",
      anchor: { day: "2026-11-04", shorts: "2026-10-28", prices: "2026-11-03" },
      annotation: { note: "=HYPERLINK(\"http://bad\")" },
      shorts,
      prices,
    });

    const csv = formatResearchPacketCsv(manifest);
    expect(csv).toContain("# stock: ASX:WBT ('=EVIL())");
    expect(csv).toContain("# note: \"'=HYPERLINK(\"\"http://bad\"\")\"");
    // Missing price on 2026-10-27 stays empty between commas
    expect(csv).toContain("2026-10-27,8.55,,false");
    // Missing short interest on 2026-10-29 stays empty between commas
    expect(csv).toContain("2026-10-29,,39.5,false");
    expect(researchPacketFileName(manifest, "csv")).toBe(
      "shorted-WBT-combined-1m-2026-11-04.csv",
    );
  });

  it("renders truthful Markdown brief with Unavailable for missing metrics", () => {
    const manifest = buildResearchPacket({
      code: "WBT",
      companyName: "Weebit Nano",
      view: "short",
      period: "3m",
      anchor: { day: "2026-11-04", shorts: "2026-10-28", prices: "2026-11-03" },
      annotation: { note: "Short pressure rose before AGM", mark: "2026-10-28" },
      shorts,
      prices: [],
    });

    const md = formatResearchPacketMarkdown(manifest);
    expect(md).toContain("Weebit Nano (ASX:WBT)");
    expect(md).toContain("Pinned snapshot as of 4 Nov 2026");
    expect(md).toContain("Short pressure rose before AGM");
    expect(md).toContain("| Closing Price (AUD) | Unavailable |");
    expect(md).toContain(manifest.packetId);
  });
});
