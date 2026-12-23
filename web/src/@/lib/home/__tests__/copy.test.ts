import { describe, expect, it } from "@jest/globals";
import { leadMoverSentence, leadSinceSentence, reportCountsSentence } from "../copy";

const lead = {
  name: "WiseTech Global",
  mover: { kind: "riser" as const, from: 10.931, to: 16.384, change: 5.45, enteredTop10: true },
};

describe("home report sentences", () => {
  it("says nothing about counts the report does not carry", () => {
    expect(reportCountsSentence({ date: "2026-12-07", counts: null })).toBeNull();
    expect(reportCountsSentence({ date: "2026-12-07", counts: { more: 289, less: 72 } })).toBe(
      "In the report for 7 Dec, 289 stocks were more shorted and 72 less.",
    );
  });

  it("names the lead's move with the report's own figures", () => {
    expect(leadMoverSentence(lead)).toBe(
      "WiseTech Global rose from 10.93% to 16.38% short in a week, and entered the top 10.",
    );
  });

  it("reads the move since the report from the figures as displayed", () => {
    expect(leadSinceSentence({ ...lead, since: null })).toBeNull();
    expect(
      leadSinceSentence({
        ...lead,
        since: { first: { date: "2026-12-08", si: 15.63 }, latest: { date: "2026-12-11", si: 15.2 } },
      }),
    ).toBe("Since then, WiseTech Global eased to 15.63% on 8 Dec and 15.20% on 11 Dec.");
    // 16.3849 shows as 16.38%, the report's own figure: held, not rose.
    expect(
      leadSinceSentence({
        ...lead,
        since: { first: { date: "2026-12-08", si: 16.3849 }, latest: { date: "2026-12-08", si: 16.3849 } },
      }),
    ).toBe("Since then, WiseTech Global held at 16.38% on 8 Dec.");
  });
});
