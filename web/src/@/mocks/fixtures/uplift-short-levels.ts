import { upliftHomeRows } from "./uplift-home";
import { LEVELS, type LevelRow, type ShortLevels } from "~/@/lib/uplift/short-levels";

/**
 * The hundred most shorted of 11 December 2026 and the level each was at on 11 September, from
 * the public site: [then, now, codes]. The nine that were new above 10% have their own figures.
 * Every other percent, and the levels of the other three periods, are made up inside a level.
 */
const MOVED: readonly (readonly [then: string, now: string, codes: string])[] = [
  ["0", "0", "LOT LYC DRO PDN 4DX PLS FLT TLX"],
  ["0", "1", "IPX TWE"],
  ["0", "2", "DMP"],
  ["1", "0", "WTC NXT EOS VUL BOE DYL SLX"],
  ["1", "1", "RIO CUV CU6 BPT EDV LLC"],
  ["1", "2", "ELD IPH BRG NAN PNV"],
  ["2", "1", "CAT DVP CYL CIA BMN MSB GDG A4N NCK TLC"],
  ["2", "2", "A2M ILU AUB LIC ASX ORA"],
  ["2", "3", "PXA ARB BEN DGT TYR"],
  ["3", "0", "LTR ELV"],
  ["3", "1", "ARU"],
  ["3", "2", "MI6 MIN ABB CHN SBM FFM CAR MTS MP1 BOQ CBO SUL PNI"],
  ["3", "3", "DXS HMC NEC TPW EVN PDI PPT HLI MAF JHX JBH PME SIG AGL NHF FMG HVN NHC"],
  ["4", "1", "CXO"],
  ["4", "2", "AYA MGH WBT SRL OBM"],
  ["4", "3", "NXG MAQ SXE EMR LIN JDO"],
  ["none", "0", "ZIP"],
  ["none", "1", "GMD"],
  ["none", "2", "GLC BJY"],
];
const REAL: Readonly<Record<string, readonly [name: string, now: number, move: number]>> = {
  LTR: ["Liontown", 14.53, 9.59],
  WTC: ["WiseTech Global", 15.2, 5.7],
  ELV: ["Elevra Lithium", 10.67, 5.7],
  EOS: ["Electro Optic Systems", 14.08, 5.57],
  VUL: ["Vulcan Energy Resources", 13.18, 5.42],
  NXT: ["NEXTDC", 14.66, 5.1],
  BOE: ["Boss Energy", 13.15, 3.48],
  SLX: ["Silex Systems", 10.13, 1.64],
  DYL: ["Deep Yellow", 10.63, 0.92],
};
const names = new Map(upliftHomeRows.map(({ code, name }) => [code, name]));
const TOPS = [16, 10, 7.5, 5, 2.5];
/** A percent inside a level, the same each time for the same place in the list. */
const inside = (level: string, place: number) => {
  const at = LEVELS.findIndex(({ id }) => id === level);
  const { from } = LEVELS[at]!;
  return Number((from + (TOPS[at]! - from) * (0.1 + ((place * 7) % 17) / 21)).toFixed(2));
};
const rows = MOVED.flatMap(([then, now, codes]) => codes.split(" ").map((code) => ({ code, then, now }))).map(({ code, then, now }, place): LevelRow => {
  const real = REAL[code];
  const today = real?.[1] ?? inside(now, place);
  const before = real ? Number((real[1] - real[2]).toFixed(2)) : then === "none" ? null : inside(then, place * 3 + 5);
  const between = before === null ? null : Number(((today + before) / 2).toFixed(2));
  return {
    code,
    name: real?.[0] ?? names.get(code) ?? code,
    now: today,
    then: [
      { pct: between, like: true },
      { pct: before, like: true },
      { pct: before === null ? null : Number((before * 0.8).toFixed(2)), like: place % 9 !== 0 },
      { pct: place % 6 === 0 || before === null ? null : Number((before * 0.6).toFixed(2)), like: place % 5 !== 0 },
    ],
  };
});
export const upliftShortLevels: ShortLevels = {
  asOf: "2026-12-11",
  dates: ["2026-11-11", "2026-09-11", "2026-06-11", "2025-12-11"],
  rows: rows.sort((a, b) => b.now - a.now),
};
