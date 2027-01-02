/// <reference types="jest" />

import type {
  OwnershipActivityPage,
  OwnershipFlowsPage,
  OwnershipMapPage,
} from "~/app/actions/ownershipDesk";
import { HEAT_PANE_WEEKS, heatRows, weekList, weekTotals } from "../movement-heatmap-static";
import {
  roundMetric,
  roundSvg,
  roundSvgPath,
  trimActivityForClient,
  trimFlowsForClient,
  trimMapForClient,
} from "../trim-desk-payload";

describe("trim-desk-payload", () => {
  it("rounds SVG coordinates to 1 decimal place without emitting -0", () => {
    expect(roundSvg(204.34342457072685)).toBe(204.3);
    expect(roundSvg(258.46)).toBe(258.5);
    expect(roundSvg(-0.01)).toBe(0);
    expect(roundSvg(12)).toBe(12);
  });

  it("rounds SVG path Bezier floats to 1 decimal place while preserving commands", () => {
    expect(
      roundSvgPath("M12,44.256152208035914C85,44.256152208035914,85,15.652286935438932,158,15.652286935438932"),
    ).toBe("M12,44.3C85,44.3,85,15.7,158,15.7");
  });

  it("rounds display metrics cleanly and preserves nulls", () => {
    expect(roundMetric(19.433600000000002, 4)).toBe(19.4336);
    expect(roundMetric(95311968472.81477, 2)).toBe(95311968472.81);
    expect(roundMetric(null, 4)).toBeNull();
  });

  it("trims OwnershipMapPage numeric float tails without dropping stocks", () => {
    const map: OwnershipMapPage = {
      ok: true,
      error: "",
      from: "2026-07-01",
      to: "2026-10-01",
      asOf: "2026-10-01",
      fundsCompared: 11,
      startFilesFrom: "",
      startFilesTo: "",
      endFilesFrom: "",
      endFilesTo: "",
      fundFrom: "",
      fundTo: "",
      stocks: [
        {
          code: "BHP",
          name: "BHP Group",
          industry: "Materials",
          marketCap: 293916585122.44995,
          disclosedPct: 19.433600000000002,
          institutionalPct: 13.1310000000001,
          hedgePct: 0,
          indexPct: 3.703474557278916,
          shortPct: 1.62613176,
          flowPp: 1.003800000000001,
          fundValueAud: 10668915623.690001,
          fundFlowAud: 198748323.66935548,
          fundChangePct: 1.8982000000000001,
          notices: 1,
        },
      ],
    };
    const trimmed = trimMapForClient(map);
    expect(trimmed.stocks).toHaveLength(1);
    expect(trimmed.stocks[0]).toMatchObject({
      code: "BHP",
      marketCap: 293916585122.45,
      disclosedPct: 19.4336,
      institutionalPct: 13.131,
      indexPct: 3.7035,
      shortPct: 1.6261,
      flowPp: 1.0038,
      fundValueAud: 10668915623.69,
      fundFlowAud: 198748323.67,
      fundChangePct: 1.8982,
    });
  });

  it("strips topHolders from OwnershipFlowsPage and drops changes only in compact mode", () => {
    const flows: OwnershipFlowsPage = {
      ok: true,
      error: "",
      from: "",
      to: "",
      asOf: "2026-10-01",
      positions: [
        {
          kind: "index_manager",
          industry: "Materials",
          exposureAud: 95311968472.81477,
          holdings: 119,
          largestCode: "BHP",
          largestPct: 15.5300000000001,
          topHolders: [{ slug: "vanguard", name: "Vanguard", exposureAud: 3e10, holdings: 40 }],
        },
      ],
      changes: [
        {
          kind: "index_manager",
          industry: "Materials",
          direction: "up",
          exposureAud: 123456.789,
          notices: 4,
        },
      ],
    };

    const full = trimFlowsForClient(flows);
    expect(full.positions[0]!.topHolders).toEqual([]);
    expect(full.positions[0]!.exposureAud).toBe(95311968472.81);
    expect(full.positions[0]!.largestPct).toBe(15.53);
    expect(full.changes).toHaveLength(1);
    expect(full.changes[0]!.exposureAud).toBe(123456.79);

    const compact = trimFlowsForClient(flows, { compact: true });
    expect(compact.positions[0]!.topHolders).toEqual([]);
    expect(compact.changes).toEqual([]);
  });

  it("drops zero-notice activity rows and slices compact mode to the newest HEAT_PANE_WEEKS without changing rendered heatRows", () => {
    const weeks = weekList("2026-01-05", "2026-04-27"); // 17 Mondays
    expect(weeks.length).toBeGreaterThan(HEAT_PANE_WEEKS);
    const activity: OwnershipActivityPage = {
      ok: true,
      error: "",
      fromWeek: weeks[0]!,
      toWeek: weeks.at(-1)!,
      asOf: "2026-05-01",
      largestMoves: [{ released: "2026-04-28", code: "BHP", holder: "Vanguard", url: "https://asx.com.au", change: 1.5 }],
      rows: [
        // Old week outside compact 10-week pane
        { industry: "Materials", weekStart: weeks[0]!, became: 3, increased: 0, decreased: 0, changed: 0, ceased: 0, nz: 0, netPp: 2.5 },
        // All-zero row inside compact pane
        { industry: "Banks", weekStart: weeks.at(-1)!, became: 0, increased: 0, decreased: 0, changed: 0, ceased: 0, nz: 0, netPp: null },
        // Active row inside compact pane
        { industry: "Materials", weekStart: weeks.at(-1)!, became: 1, increased: 2, decreased: 0, changed: 0, ceased: 0, nz: 0, netPp: 1.25 },
      ],
    };

    const fullTrimmed = trimActivityForClient(activity);
    expect(fullTrimmed.fromWeek).toBe(activity.fromWeek);
    expect(fullTrimmed.rows).toHaveLength(2);
    expect(fullTrimmed.largestMoves).toEqual([]);
    expect(heatRows(fullTrimmed.rows, weeks, null)).toEqual(heatRows(activity.rows, weeks, null));
    expect(weekTotals(fullTrimmed.rows, weeks)).toEqual(weekTotals(activity.rows, weeks));

    const compactTrimmed = trimActivityForClient(
      {
        ...activity,
        rows: activity.rows.map((r) => (r.netPp === 1.25 ? { ...r, netPp: 1.2500000000001 } : r)),
      },
      { compact: true },
    );
    const expectedCompactWeeks = weeks.slice(-HEAT_PANE_WEEKS);
    expect(weekList(compactTrimmed.fromWeek, compactTrimmed.toWeek)).toEqual(expectedCompactWeeks);
    expect(compactTrimmed.rows).toHaveLength(1);
    expect(compactTrimmed.rows[0]!.netPp).toBe(1.25);
    expect(heatRows(compactTrimmed.rows, expectedCompactWeeks, null)).toEqual(
      heatRows(activity.rows, expectedCompactWeeks, null),
    );
  });
});
