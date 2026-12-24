/** @jest-environment node */
import { customReverseDcfSeed, readCalculatorParams } from "~/app/calculators/calculator-inputs";
import { growthPath, money, price, priceRises } from "../calculators";
import { nearestDot, placeLabels } from "../dot-labels";

describe("money and price", () => {
  it("shortens, and never prints a figure it does not have", () => {
    expect([1.25e9, 80e6, 650_000, 42, 0].map(money)).toEqual([
      "$1.25B",
      "$80.0M",
      "$650K",
      "$42",
      "$0",
    ]);
    expect(money(-150e6)).toBe("−$150.0M");
    expect(money(NaN)).toBe("–");
    expect([1234.5, -2, -0.001].map(price)).toEqual(["$1,234.50", "−$2.00", "$0.00"]);
  });
});

describe("priceRises", () => {
  it("works the loss from shares, price and rise", () => {
    const rows = priceRises(80e6, 3.5, 20);
    expect(rows.map(({ rise }) => rise)).toEqual([10, 20, 30, 40, 60]);
    expect(rows[1]!.price).toBeCloseTo(4.2);
    expect(rows[1]!.cost).toBeCloseTo(336e6);
    expect(rows[1]!.loss).toBeCloseTo(56e6);
  });

  it("puts a rise of its own in order, and none for zero", () => {
    expect(priceRises(1, 1, 25).map(({ rise }) => rise)).toEqual([10, 20, 25, 30, 40, 60]);
    expect(priceRises(1, 1, 0)).toHaveLength(5);
  });
});

it("grows a figure from the first year on", () => {
  expect(growthPath(100, 10, 3).map(Math.round)).toEqual([110, 121, 133]);
});

describe("placeLabels", () => {
  const frame = { left: 0, right: 200, top: 0, bottom: 100 };

  it("goes right, then left at the edge", () => {
    const labels = placeLabels(
      [
        { x: 50, y: 50, r: 5, text: "WTC" },
        { x: 190, y: 50, r: 5, text: "NXT" },
      ],
      [0, 1],
      frame,
      10,
    );
    expect(labels.map(({ anchor }) => anchor)).toEqual(["start", "end"]);
  });

  it("leaves out a name with no room, and stops at the most asked for", () => {
    const crowd = Array.from({ length: 25 }, (_, i) => ({
      x: 60 + (i % 5) * 8,
      y: 40 + Math.floor(i / 5) * 8,
      r: 6,
      text: "ABC",
    }));
    const all = crowd.map((_, i) => i);
    expect(placeLabels(crowd, [12], frame, 10)).toEqual([]);
    expect(placeLabels(crowd, all, frame, 2)).toHaveLength(2);
  });
});

it("finds the nearest dot within reach", () => {
  const dots = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ];
  expect(nearestDot(dots, 7, 0, 20)).toBe(1);
  expect(nearestDot(dots, 100, 0, 20)).toBe(-1);
});

describe("the calculators' address and figures", () => {
  const read = (query: string) => readCalculatorParams(new URLSearchParams(query), "dcf");

  it("opens the tab, code and holdings a link names", () => {
    expect(read("tab=portfolio&h=BHP:10&code= wtc ")).toEqual({
      tab: "portfolio",
      code: "WTC",
      holdings: "BHP:10",
    });
    expect(read("tab=other&code=")).toEqual({ tab: "dcf", code: "ASX", holdings: null });
  });

  it("seeds the model from figures in millions", () => {
    const figures = {
      stockCode: "WTC",
      marketCapM: 2500,
      netDebtM: 150,
      freeCashFlowM: 140,
      sharesM: 250,
      rbaRatePct: 4.1,
      rbaAsOf: null,
    };
    const seed = customReverseDcfSeed(figures);
    expect(seed.sharePriceAud).toBe(10);
    expect(seed.defaultWaccPct).toBe(9.1);
    expect(seed.impliedGrowthPct).not.toBeNull();
    expect(customReverseDcfSeed({ ...figures, freeCashFlowM: 0 }).unavailableReason).toMatch(
      /positive/,
    );
  });
});
