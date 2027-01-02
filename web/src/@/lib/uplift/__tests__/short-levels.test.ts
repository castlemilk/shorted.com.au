import { upliftShortLevels as data } from "~/@/mocks/fixtures/uplift-short-levels";
import { interWidth } from "~/@/mocks/inter-widths";
import { PAD, PAD_PAIR } from "../flow-layout";
import { LEVELS, drawLevels, levelOf, newcomers, pickLevel, rowsIn, type LevelPicks } from "../short-levels";

const THREE = 1;

it("puts a percent at the level that starts at it", () => {
  expect([10, 9.999, 7.5, 5, 2.5, 2.49, 0, null].map(levelOf)).toEqual(["0", "1", "1", "2", "3", "4", "4", "none"]);
});

it("runs every company from one level to another, each as thick as the next", () => {
  const { boxes, streams } = drawLevels(data, THREE, {}, { width: 868, ruler: interWidth });
  for (const side of [0, 1]) expect(boxes.filter(({ column }) => column === side).reduce((sum, { value }) => sum + value, 0)).toBe(data.rows.length);
  expect(boxes.filter(({ column }) => column === 1).map(({ name, figure }) => `${name}: ${figure}`)).toEqual([
    "10% or more: 18 companies",
    "7.5 to 10%: 21 companies",
    "5 to 7.5%: 32 companies",
    "2.5 to 5%: 29 companies",
  ]);
  expect(streams.find(({ from, to }) => from === "0|1" && to === "1|0")).toMatchObject({ kind: "level-1", into: "level-0" });
  // A box wears its own level's colour, whatever runs into it.
  for (const box of boxes) expect(box.lead).toBe(`level-${box.id}`);
});

it("knows who is new at the heaviest level", () => {
  expect(newcomers(data, THREE).map(({ code }) => code).sort()).toEqual(["BOE", "DYL", "ELV", "EOS", "LTR", "NXT", "SLX", "VUL", "WTC"]);
});

it("lets the other side go where nothing runs between the two", () => {
  const picks = pickLevel(data, THREE, {}, "now", "0");
  expect(pickLevel(data, THREE, picks, "then", "1")).toEqual({ now: "0", then: "1" });
  expect(rowsIn(data, THREE, { now: "0", then: "1" })).toHaveLength(7);
  expect(pickLevel(data, THREE, picks, "then", "4")).toEqual({ then: "4" });
  expect(pickLevel(data, THREE, picks, "now", "0")).toEqual({ now: undefined });
});

it("fits every level's words, whatever is chosen, down to the narrowest phone", () => {
  const choices: LevelPicks[] = [{}, ...LEVELS.slice(0, 4).map(({ id }) => ({ now: id })), { then: "none" }];
  for (const [at] of data.dates.entries()) {
    for (const picks of choices.filter((one) => rowsIn(data, at, one).length > 0)) {
      for (const width of [288, 328, 358, 398, 700, 720, 868, 1100]) {
        const pair = width < 720;
        const pad = pair ? PAD_PAIR : PAD;
        for (const box of drawLevels(data, at, picks, { width, ruler: interWidth, pair }).boxes) {
          const room = box.width - pad.left - pad.right;
          expect([width, box.name, Math.max(...box.lines.map((line) => interWidth(line)), interWidth(box.figure)) <= room]).toEqual([width, box.name, true]);
          expect(box.lines.join(" ")).toBe(box.name);
          if (box.inline && box.figure) expect(interWidth(box.name) + 12 + interWidth(box.figure)).toBeLessThanOrEqual(room);
        }
      }
    }
  }
});
