/** @jest-environment node */
import { upliftIndustryGlobe } from "~/@/mocks/fixtures/uplift-industry-globe";
import { buildGlobe, fillOf, findOnGlobe, inkOn, type GlobeLook } from "../globe-view";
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
