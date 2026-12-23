import {
  changeStep,
  fitTile,
  layoutGroups,
  levelStep,
  squarify,
  type Placed,
  type Rect,
} from "../treemap-layout";

const RECT: Rect = { x: 0, y: 0, w: 1200, h: 520 };
const area = (r: Rect) => r.w * r.h;

function overlaps(a: Rect, b: Rect): boolean {
  const eps = 1e-6;
  return a.x + eps < b.x + b.w && b.x + eps < a.x + a.w && a.y + eps < b.y + b.h && b.y + eps < a.y + a.h;
}

function expectNoOverlap(tiles: readonly Rect[]) {
  for (let i = 0; i < tiles.length; i++) {
    for (let j = i + 1; j < tiles.length; j++) {
      expect(overlaps(tiles[i]!, tiles[j]!)).toBe(false);
    }
  }
}

function expectInside(tiles: readonly Rect[], rect: Rect) {
  const eps = 1e-6;
  for (const t of tiles) {
    expect(t.x).toBeGreaterThanOrEqual(rect.x - eps);
    expect(t.y).toBeGreaterThanOrEqual(rect.y - eps);
    expect(t.x + t.w).toBeLessThanOrEqual(rect.x + rect.w + eps);
    expect(t.y + t.h).toBeLessThanOrEqual(rect.y + rect.h + eps);
  }
}

const values = [16.95, 16.9, 15.24, 15.2, 14.66, 9.3, 9.2, 9.2, 6.1, 4.4, 3.7, 0.4, 0.05];

describe("squarify", () => {
  const items = values.map((value, i) => ({ item: `T${i}`, value }));
  const tiles = squarify(items, RECT);

  it("gives every tile an area proportional to its value and fills the rect", () => {
    const total = values.reduce((s, v) => s + v, 0);
    expect(tiles).toHaveLength(values.length);
    for (const t of tiles) {
      const v = values[Number(t.item.slice(1))]!;
      expect(area(t)).toBeCloseTo((v / total) * area(RECT), 6);
    }
    expect(tiles.reduce((s, t) => s + area(t), 0)).toBeCloseTo(area(RECT), 6);
  });

  it("never overlaps two tiles and keeps every tile inside the rect", () => {
    expectNoOverlap(tiles);
    expectInside(tiles, RECT);
  });

  it("places largest first and keeps input order on ties, whatever order the input came in", () => {
    expect(tiles.map((t) => t.item).slice(0, 3)).toEqual(["T0", "T1", "T2"]);
    // T6 and T7 tie at 9.2: the earlier input stays first.
    const order = tiles.map((t) => t.item);
    expect(order.indexOf("T6")).toBeLessThan(order.indexOf("T7"));
    const again = squarify([...items].reverse(), RECT);
    const byItem = (list: Placed<string>[]) => Object.fromEntries(list.map((t) => [t.item, [t.x, t.y, t.w, t.h]]));
    // Ties resolve by input order, so only the tied pair may swap places.
    const a = byItem(tiles);
    const b = byItem(again);
    for (const key of Object.keys(a)) if (key !== "T6" && key !== "T7") expect(b[key]).toEqual(a[key]);
  });

  it("drops items it cannot size and survives degenerate input", () => {
    expect(squarify([], RECT)).toEqual([]);
    expect(squarify([{ item: "a", value: 3 }], { x: 0, y: 0, w: 0, h: 100 })).toEqual([]);
    expect(
      squarify(
        [
          { item: "zero", value: 0 },
          { item: "neg", value: -2 },
          { item: "nan", value: Number.NaN },
          { item: "inf", value: Number.POSITIVE_INFINITY },
        ],
        RECT,
      ),
    ).toEqual([]);
    const one = squarify([{ item: "only", value: 5 }, { item: "zero", value: 0 }], { x: 10, y: 20, w: 300, h: 100 });
    expect(one).toEqual([{ item: "only", x: 10, y: 20, w: 300, h: 100 }]);
  });
});

describe("layoutGroups", () => {
  const groups = [
    { group: "Materials", items: [16.95, 16.9, 14.53, 9.2, 0.3].map((value, i) => ({ item: `M${i}`, value })) },
    { group: "Energy", items: [14.24, 13.15].map((value, i) => ({ item: `E${i}`, value })) },
    { group: "Empty", items: [{ item: "x", value: 0 }] },
    { group: "Banks", items: [{ item: "B0", value: 0.4 }] },
  ];
  const laid = layoutGroups(groups, RECT);

  it("sizes groups by their sums, drops empty ones and keeps every tile in its group below its label band", () => {
    expect(laid.map((g) => g.group)).toEqual(["Materials", "Energy", "Banks"]);
    expectNoOverlap(laid);
    expectNoOverlap(laid.flatMap((g) => g.tiles));
    for (const g of laid) {
      expectInside(g.tiles, { x: g.x, y: g.y + g.header, w: g.w, h: g.h - g.header });
    }
    expect(laid[0]!.header).toBe(20);
    // A sliver of a group gets no label band.
    expect(laid[2]!.header).toBe(0);
  });
});

describe("changeStep and levelStep", () => {
  it("is flat when the change prints as 0.00, and steps by size either way", () => {
    expect(changeStep(0.004)).toEqual({ kind: "flat" });
    expect(changeStep(-0.004)).toEqual({ kind: "flat" });
    expect(changeStep(0.006)).toEqual({ kind: "rise", step: 1 });
    expect(changeStep(-1.5)).toEqual({ kind: "fall", step: 2 });
    expect(changeStep(5.7)).toEqual({ kind: "rise", step: 3 });
    expect(changeStep(null)).toEqual({ kind: "none" });
    expect(changeStep(Number.NaN)).toEqual({ kind: "none" });
  });

  it("puts short interest on the five-step level ramp", () => {
    expect([0, 1.99, 2, 6.9, 7, 9.99, 10, 40].map(levelStep)).toEqual([0, 0, 1, 2, 3, 3, 4, 4]);
  });
});

describe("fitTile", () => {
  const text = { code: "LYC", si: "16.9%", change: "▲ +6.74 pp" };

  it("adds the code, then the figure, then the change as the tile grows", () => {
    expect(fitTile(20, 20, text).show).toBe(0);
    expect(fitTile(40, 30, text).show).toBe(1);
    expect(fitTile(60, 48, text)).toEqual({ show: 2, size: "compact" });
    expect(fitTile(100, 64, text)).toEqual({ show: 3, size: "compact" });
    expect(fitTile(140, 90, text)).toEqual({ show: 3, size: "large" });
  });

  it("never prints a line wider than the tile", () => {
    // Tall enough for three lines but too narrow for the change line.
    expect(fitTile(52, 200, text).show).toBe(2);
    expect(fitTile(140, 90, { ...text, change: null })).toEqual({ show: 2, size: "large" });
  });
});
