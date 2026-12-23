/**
 * SAMPLE DATA for the design system showcase and the treemap tests. Not a live
 * read and not to be shown as one.
 *
 * 52 stocks in 15 industries, shaped like the design's home page sample: the
 * three-month figures follow it (11 Sep to 11 Dec 2026), the one-month changes
 * are made up for the showcase. Like a real read it has holes: four stocks
 * have no comparable change and say why, ILU's change rounds to 0.00 (flat),
 * AUB has no industry on record, and SMR is a tiny position that gets a tile
 * too small to print on.
 */
import { createSlug } from "~/@/lib/industry-slug";
import type { ShortRow, ShortRowGroup } from "~/@/lib/shorts/rows";

/** [code, name, industry, short interest %, 3M change pp, 1M change pp, note when a change is null] */
type Entry = [string, string, string | null, number, number | null, number | null, string?];

const ENTRIES: Entry[] = [
  ["LOT", "Lotus Resources", "Materials", 16.95, 0.07, 1.24],
  ["LYC", "Lynas Rare Earths", "Materials", 16.9, 6.74, 1.87],
  ["DRO", "DroneShield", "Capital Goods", 15.24, -0.74, -0.27],
  ["WTC", "WiseTech Global", "Software & Services", 15.2, 5.7, 4.65],
  ["NXT", "NEXTDC", "Software & Services", 14.66, 5.1, -0.17],
  ["LTR", "Liontown", "Materials", 14.53, 9.59, 2.07],
  ["PDN", "Paladin Energy", "Energy", 14.24, 3.12, -1.94],
  ["EOS", "Electro Optic Systems Holdings", "Capital Goods", 14.08, 5.57, 1.42],
  ["VUL", "Vulcan Energy Resources", "Materials", 13.18, 5.42, -2.84],
  ["BOE", "Boss Energy", "Energy", 13.15, 3.48, 0.88],
  ["ZIP", "Zip Co", "Financial Services", 13.14, null, null, "Share consolidation, 1 Dec"],
  ["4DX", "4DMedical", "Health Care Equipment & Services", 12.94, 0.52, 0.66],
  ["PLS", "PLS Group", "Materials", 12.23, 0.99, -6.36],
  ["FLT", "Flight Centre Travel Group", "Consumer Services", 11.02, 0.01, 0.09],
  ["TLX", "Telix Pharmaceuticals", "Pharmaceuticals, Biotechnology & Life Sciences", 10.68, -0.14, -0.08],
  ["ELV", "Elevra Lithium", "Materials", 10.67, 5.7, -1.85],
  ["DYL", "Deep Yellow", "Energy", 10.63, 0.92, -2.23],
  ["SLX", "Silex Systems", "Capital Goods", 10.13, 1.64, 0.74],
  ["RIO", "Rio Tinto", "Materials", 9.52, -0.41, 0.27],
  ["CAT", "Catapult Sports", "Software & Services", 9.46, 2.85, 0.76],
  ["CXO", "Core Lithium", "Materials", 9.37, 9.0, 0.38],
  ["CUV", "Clinuvel Pharmaceuticals", "Pharmaceuticals, Biotechnology & Life Sciences", 9.3, 0.99, 0.31],
  ["CU6", "Clarity Pharmaceuticals", "Pharmaceuticals, Biotechnology & Life Sciences", 9.2, 0.81, -0.42],
  ["BPT", "Beach Energy", "Energy", 8.88, 1.38, 0.55],
  ["EDV", "Endeavour Group", "Consumer Staples Distribution & Retail", 8.7, -0.51, -0.12],
  ["LLC", "Lendlease Group", "Real Estate Management & Development", 8.56, -0.01, 0.21],
  ["MSB", "Mesoblast", "Pharmaceuticals, Biotechnology & Life Sciences", 8.5, 1.17, 0.64],
  ["TWE", "Treasury Wine Estates", "Food, Beverage & Tobacco", 8.0, -3.33, -1.06],
  ["GMD", "Genesis Minerals", "Materials", 7.71, null, null, "Share issue (+68% shares on issue), 26 Nov"],
  ["TLC", "The Lottery", "Consumer Services", 7.65, 1.31, 0.48],
  ["ELD", "Elders", "Food, Beverage & Tobacco", 7.34, -2.55, -0.93],
  ["AYA", "Artrya", "Health Care Equipment & Services", 7.27, 5.06, 2.31],
  ["MGH", "Maas Group Holdings", "Capital Goods", 6.98, 6.17, 0.85],
  ["GLC", "Glencore", "Materials", 6.78, null, -0.22, "Not reported on 11 Sep"],
  ["MIN", "Mineral Resources", "Materials", 6.76, 2.92, 1.12],
  ["NAN", "Nanosonics", "Health Care Equipment & Services", 6.61, -0.89, -0.35],
  ["DMP", "Domino's Pizza Enterprises", "Consumer Services", 6.26, -5.75, -3.4],
  ["CAR", "CAR Group", "Media & Entertainment", 6.13, 1.46, 0.52],
  ["BJY", "Barrenjoey Group", "Financial Services", 6.05, null, 0.34, "Not reported on 11 Sep"],
  ["ILU", "Iluka Resources", "Materials", 5.98, -0.004, 0.003],
  ["MP1", "Megaport", "Software & Services", 5.7, 2.64, 1.02],
  ["AUB", "AUB Group", null, 5.62, -0.64, -0.19],
  ["BOQ", "Bank of Queensland", "Banks", 5.45, 1.42, 0.37],
  ["ASX", "ASX", "Financial Services", 5.37, 0.28, 0.11],
  ["DXS", "Dexus", "Equity Real Estate Investment Trusts (REITs)", 4.85, 1.32, 0.29],
  ["NEC", "Nine Entertainment Co. Holdings", "Media & Entertainment", 4.79, 0.3, -0.18],
  ["BEN", "Bendigo and Adelaide Bank", "Banks", 4.2, -0.84, -0.47],
  ["TYR", "Tyro Payments", "Financial Services", 4.1, -2.12, -0.66],
  ["AGL", "AGL Energy", "Utilities", 3.75, -1.11, -0.24],
  ["NHF", "nib Holdings", "Insurance", 3.75, 0.67, 0.2],
  ["JDO", "Judo Capital Holdings", "Banks", 3.7, 1.23, 0.58],
  ["SMR", "Stanmore Resources", "Energy", 0.42, 0.05, -0.01],
];

/** The ISO date every sample figure is as at. */
export const SAMPLE_TREEMAP_AS_AT = "2026-12-11";
/** Where each sample period's change is measured from. */
export const SAMPLE_TREEMAP_FROM = { "1m": "2026-11-11", "3m": "2026-09-11" } as const;

function toGroups(pick: (e: Entry) => number | null): ShortRowGroup[] {
  const byName = new Map<string, ShortRowGroup>();
  for (const e of ENTRIES) {
    const [code, name, industry, si, , , note] = e;
    const change = pick(e);
    const row: ShortRow = {
      code,
      name,
      logoSrc: null,
      industry,
      si,
      date: SAMPLE_TREEMAP_AS_AT,
      change,
      ...(change === null && note ? { changeNote: note } : {}),
      series: null,
    };
    const key = industry ?? "Industry not on record";
    const group = byName.get(key) ?? { name: key, href: industry ? `/industry/${createSlug(industry)}` : null, rows: [] };
    group.rows.push(row);
    byName.set(key, group);
  }
  return [...byName.values()];
}

/** Sample groups with the change over three months. */
export const SAMPLE_TREEMAP_GROUPS_3M: readonly ShortRowGroup[] = toGroups((e) => e[4]);
/** Sample groups with the change over one month. */
export const SAMPLE_TREEMAP_GROUPS_1M: readonly ShortRowGroup[] = toGroups((e) => e[5]);
