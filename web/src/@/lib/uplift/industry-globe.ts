import type { DayReport } from "./markets";
import { dayRows } from "./markets";
import { cellsOf, colourGroups, packing, share, type Vec } from "./globe-pack";
import type { GlobeCompany, GlobeIndustry } from "./globe-view";
import { SHORT_NAMES } from "./industry-short-names";
import { createSlug } from "~/@/lib/industry-slug";

/** One company as it travels: code, name, industry, percent, change, cap in $M, then its site and weight. */
type Row = [string, string, number, number, number | null, number | null, number, number, number, number];
export interface IndustryGlobeData {
  /** The report the figures are from, and the one they are compared with. */
  asOf: string;
  since: string | null;
  industries: GlobeIndustry[];
  companies: Row[];
}
/** A day's report with what the globe needs beyond it. */
export interface SizedReport extends DayReport {
  stocks: readonly (DayReport["stocks"][number] & { marketCap?: number })[];
}

/** Where each industry starts on the globe, in degrees, so that related ones sit together. */
const HOMES: Record<string, readonly [number, number]> = {
  Materials: [-20, 8],
  Energy: [115, -40],
  Utilities: [-118, 38],
  "Capital Goods": [-130, -25],
  Transportation: [75, 60],
  "Commercial & Professional Services": [-160, -58],
  "Software & Services": [90, -84],
  "Technology Hardware & Equipment": [-60, -55],
  "Semiconductors & Semiconductor Equipment": [-100, -62],
  "Telecommunication Services": [-20, -66],
  "Media & Entertainment": [-93, -18],
  "Health Care Equipment & Services": [57, -37],
  "Pharmaceuticals, Biotechnology & Life Sciences": [-95, -46],
  "Consumer Discretionary Distribution & Retail": [-116, 4],
  "Consumer Durables & Apparel": [115, -3],
  "Consumer Staples Distribution & Retail": [93, 12],
  "Food, Beverage & Tobacco": [72, 10],
  "Consumer Services": [54, 22],
  "Automobiles & Components": [126, -9],
  Banks: [173, -13],
  "Financial Services": [130, 32],
  Insurance: [-165, 30],
  "Equity Real Estate Investment Trusts (REITs)": [-127, 76],
  "Real Estate Management & Development": [-93, 9],
  "Household & Personal Products": [100, 30],
  Other: [90, -17],
};
const SHORTER: Record<string, string> = {
  ...SHORT_NAMES,
  "Semiconductors & Semiconductor Equipment": "Chips",
  "Technology Hardware & Equipment": "Hardware",
  Transportation: "Transport",
  Other: "Not classified",
};

function homeOf(name: string): Vec {
  const [east, north] = HOMES[name] ?? [share(name) * 360 - 180, share(`${name} north`) * 120 - 60];
  const [a, b] = [(east * Math.PI) / 180, (north * Math.PI) / 180];
  return [Math.cos(b) * Math.sin(a), Math.sin(b), Math.cos(b) * Math.cos(a)];
}

/** The cell of a company no price is held for: as for one worth this, in millions. */
const UNPRICED = 20;
/** No cell is smaller than one for this, or the smallest could not be seen or pressed. */
const SMALLEST = 15;
/** Area goes with the square root of market cap: four times the company, twice the cell. */
export const sizeOf = (cap: number | null) => Math.sqrt(Math.max(SMALLEST, cap ?? UNPRICED));

const to = (value: number, places: number) => Number(value.toFixed(places));

/**
 * Lays the companies of a report out on the globe. Market cap is the last close times the shares
 * ASIC counts on issue, which is the count behind the percent short, so a company whose home
 * listing is overseas is sized by what is held here.
 *
 * `breathe` is awaited between rounds of the packing, so that it never holds a server up.
 */
export async function layOutGlobe(
  now: SizedReport,
  before: SizedReport | null,
  breathe?: () => Promise<void>,
): Promise<IndustryGlobeData> {
  const caps = new Map(now.stocks.map(({ productCode, marketCap }) => [productCode, marketCap ?? 0]));
  const rows = dayRows(now, before)
    .map((row) => ({ ...row, industry: row.industry ?? "Other" }))
    .sort((a, b) => a.code.localeCompare(b.code));
  const names = [...new Set(rows.map(({ industry }) => industry))].sort();
  const figures = rows.map((row) => {
    const cap = caps.get(row.code) ?? 0;
    return { ...row, group: names.indexOf(row.industry), cap: cap > 0 ? to(cap / 1e6, cap < 1e9 ? 1 : 0) : null };
  });

  const work = packing(
    figures.map(({ code, group, cap }) => ({ code, group, size: sizeOf(cap) })),
    names.map(homeOf),
  );
  let step = work.next();
  while (!step.done) {
    await breathe?.();
    step = work.next();
  }
  const sites = step.value.map(({ p, weight }) => ({
    p: [to(p[0], 5), to(p[1], 5), to(p[2], 5)] as Vec,
    weight: to(weight, 6),
  }));
  const hues = colourGroups(
    cellsOf(sites),
    figures.map(({ group }) => group),
    4,
  );
  return {
    asOf: now.date,
    since: before?.date ?? null,
    industries: names.map((name, index) => ({
      name: name === "Other" ? "Not classified" : name,
      short: SHORTER[name] ?? name,
      slug: createSlug(name),
      hue: hues.get(index) ?? 0,
    })),
    companies: figures.map(({ code, name, group, pct, change, cap }, i) => [
      code,
      name,
      group,
      to(pct, 2),
      change === null ? null : to(change, 2),
      cap,
      ...sites[i]!.p,
      sites[i]!.weight,
    ]),
  };
}

/** The companies as the globe draws them. */
export const companiesOf = ({ companies }: IndustryGlobeData): GlobeCompany[] =>
  companies.map(([code, name, industry, pct, change, cap, x, y, z, weight]) => ({
    code,
    name,
    industry,
    pct,
    change,
    cap,
    site: { p: [x, y, z], weight },
  }));
