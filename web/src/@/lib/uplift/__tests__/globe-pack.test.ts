/** @jest-environment node */
import {
  angle,
  cellsOf,
  colourGroups,
  measure,
  packGlobe,
  piecesOf,
  share,
  type PackItem,
  type Vec,
} from "../globe-pack";

const GROUPS = 24;
/** Evenly spread places for the groups to start from. */
const homes = Array.from({ length: GROUPS }, (_, i): Vec => {
  const y = 1 - (2 * (i + 0.5)) / GROUPS;
  const turn = i * 2.39996;
  const r = Math.sqrt(1 - y * y);
  return [r * Math.cos(turn), y, r * Math.sin(turn)];
});
/**
 * A few large companies, many small ones, and industries of very different sizes, as on the ASX.
 * `first` is the share of them in one industry: there, nearly half are miners.
 */
const market = (count: number, first = 0): PackItem[] =>
  Array.from({ length: count }, (_, i) => {
    const code = `C${i}`;
    return {
      code,
      group: share(`${code} first`) < first ? 0 : Math.min(i, Math.floor(share(`${code} group`) ** 1.6 * GROUPS)),
      size: Math.sqrt(15 + 200_000 * share(code) ** 9),
    };
  });

describe.each([
  [60, 0],
  [800, 0.45],
])("%i companies, %d of them in one industry", (count, first) => {
  const items = market(count, first);
  const sites = packGlobe(items, homes);
  const cells = cellsOf(sites);
  const groups = items.map(({ group }) => group);
  const areas = cells.map((cell) => measure(cell).area);

  it("covers the whole ball, with a cell for each", () => {
    expect(areas.reduce((sum, area) => sum + area, 0)).toBeCloseTo(4 * Math.PI, 4);
    expect(Math.min(...areas)).toBeGreaterThan(0);
  });

  it("gives each an area in step with its size", () => {
    const all = items.reduce((sum, { size }) => sum + size, 0);
    const off = items
      .map(({ size }, i) => Math.abs(areas[i]! / ((size / all) * 4 * Math.PI) - 1))
      .sort((a, b) => a - b);
    expect(off.at(-1)).toBeLessThan(0.05);
  });

  it("keeps each industry in one piece, and tells neighbours apart with four colours", () => {
    expect([...piecesOf(cells, groups)].filter(([, pieces]) => pieces > 1)).toEqual([]);
    const colours = colourGroups(cells, groups, 4);
    cells.forEach((cell, i) =>
      cell.across.forEach((j) => {
        if (groups[i] !== groups[j]) expect(colours.get(groups[i]!)).not.toBe(colours.get(groups[j]!));
      }),
    );
  });
});

it("always gives the same globe, and hardly moves a company when sizes change a little", () => {
  const items = market(200);
  const sites = packGlobe(items, homes);
  expect(packGlobe(items, homes)).toEqual(sites);
  const next = packGlobe(
    items.map((item) => ({ ...item, size: item.size * (0.99 + 0.02 * share(`${item.code} next`)) })),
    homes,
  );
  const moved = sites.map(({ p }, i) => angle(p, next[i]!.p)).sort((a, b) => a - b);
  // The width of a middling cell is about 0.25.
  expect(moved[100]).toBeLessThan(0.12);
});

it("draws one company as the whole ball's only site without failing", () => {
  expect(packGlobe([{ code: "ONE", group: 0, size: 1 }], homes)).toHaveLength(1);
});
