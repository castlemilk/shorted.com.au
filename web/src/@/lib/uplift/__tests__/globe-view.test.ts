/** @jest-environment node */
import { upliftIndustryGlobe } from "~/@/mocks/fixtures/uplift-industry-globe";
import { buildGlobe, drawGlobe, fillOf, findOnGlobe, inkOn, type GlobeLook } from "../globe-view";
import { companiesOf } from "../industry-globe";

const globe = buildGlobe(upliftIndustryGlobe.industries, companiesOf(upliftIndustryGlobe));
const look = {
  flat: "#flat",
  none: "#none",
  rose: ["#r1", "#r2", "#r3"],
  fell: ["#f1", "#f2", "#f3"],
  level: ["#l0", "#l1", "#l2", "#l3", "#l4"],
} as unknown as GlobeLook;

it("finds a company under every point of the ball and none off it", () => {
  const view = { yaw: 0.7, pitch: -0.4, radius: 190, x: 200, y: 200 };
  for (let x = 12; x < 390; x += 11) {
    for (let y = 12; y < 390; y += 11) {
      const inside = Math.hypot(x - 200, y - 200) < 189;
      const found = findOnGlobe(globe, [], view, x, y);
      if (inside) expect(found && "tile" in found && found.tile.code).toBeTruthy();
    }
  }
  expect(findOnGlobe(globe, [], view, 2, 2)).toBeNull();
});

it("finds each company at its own middle once it faces us", () => {
  const wrong = globe.tiles.filter(({ code, middle: [x, y, z] }) => {
    const view = { yaw: Math.atan2(x, z), pitch: Math.asin(y), radius: 190, x: 200, y: 200 };
    const found = findOnGlobe(globe, [], view, 200, 200);
    return !(found && "tile" in found && found.tile.code === code);
  });
  expect(wrong.map(({ code }) => code)).toEqual([]);
});

it("gives an industry's tag before the company beneath it", () => {
  const view = { yaw: 0, pitch: 0, radius: 190, x: 200, y: 200 };
  const region = globe.regions[0]!;
  const tags = [{ region, x: 200, y: 200, width: 60, height: 20 }];
  expect(findOnGlobe(globe, tags, view, 215, 205)).toEqual({ region });
});

const plain = "#808080";
const colours = {
  ...look, ground: plain, ring: plain, dim: plain, flat: plain, none: plain, hue: [plain],
  rose: [plain, plain, plain], fell: [plain, plain, plain], level: [plain, plain, plain, plain, plain],
};
const all = { look: colours, by: "change", lit: () => true, region: null, picked: null, over: null, scale: 1 } as const;
/** A canvas that draws nothing and keeps the words it was given. */
function paper() {
  const words: { text: string; x: number; y: number; size: number }[] = [];
  let size = 0;
  const ctx = new Proxy({ canvas: { width: 400, height: 400 } } as Record<string, unknown>, {
    get: (own, key: string) =>
      own[key] ??
      (key === "measureText"
        ? (text: string) => ({ width: text.length * 6 })
        : key === "fillText"
          ? (text: string, x: number, y: number) => words.push({ text, x, y, size })
          : () => ({ addColorStop: () => undefined })),
    set: (_, key, value) => {
      if (key === "font") size = parseFloat(String(value).split(" ")[1]!);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, words };
}

it("never cuts a name at the edge of the picture, however close the look", () => {
  let codes = 0;
  for (const zoom of [1, 1.7, 3, 5, 7]) {
    for (let yaw = 0; yaw < 6.3; yaw += 0.5) {
      const { ctx, words } = paper();
      drawGlobe(ctx, globe, { yaw, pitch: 0.2, radius: 190 * zoom, x: 200, y: 200 }, all);
      for (const { text, x, y, size } of words) {
        codes += 1;
        const half = text.length * 0.34 * size;
        expect([x - half, 400 - x - half, y - size / 2, 400 - y - size / 2].every((room) => room > 0)).toBe(true);
      }
    }
  }
  expect(codes).toBeGreaterThan(500);
});

it("keeps an industry's tag on its own companies, whichever way the globe faces", () => {
  const { ctx } = paper();
  let shown = 0;
  for (let yaw = 0; yaw < 6.3; yaw += 0.3) {
    const view = { yaw, pitch: 0.3, radius: 190, x: 200, y: 200 };
    for (const { region, x, y, width, height } of drawGlobe(ctx, globe, view, all)) {
      shown += 1;
      for (const [dx, dy] of [[0, 0], [-0.42, -0.4], [0.42, -0.4], [-0.42, 0.4], [0.42, 0.4]] as const) {
        const under = findOnGlobe(globe, [], view, x + dx * width, y + dy * height);
        expect(under && "tile" in under && under.tile.industry).toBe(region.index);
      }
    }
  }
  expect(shown).toBeGreaterThan(40);
});

it("is red for a rise, green for a fall, and its own grey when two reports cannot be compared", () => {
  const change = (value: number | null) => fillOf({ pct: 5, change: value }, "change", look);
  expect([0.3, 1, 3].map(change)).toEqual(["#r1", "#r2", "#r3"]);
  expect([-0.3, -1, -3].map(change)).toEqual(["#f1", "#f2", "#f3"]);
  expect([change(0.1), change(null)]).toEqual(["#flat", "#none"]);
  expect([0, 2, 9.99, 10].map((pct) => fillOf({ pct, change: null }, "level", look))).toEqual(["#l0", "#l1", "#l3", "#l4"]);
});

it("writes in black on a light fill and white on a dark one", () => {
  expect([inkOn("#f4c1c7"), inkOn("#c0263a")]).toEqual(["#111111", "#ffffff"]);
});
