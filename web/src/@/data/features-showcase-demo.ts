/**
 * Mega-cached static ASX demo dataset powering `/features` interactive
 * dashboard masonry showcase. Zero runtime Postgres or Cloud Run queries per
 * visitor — keeps demo traffic at near-zero cost while showcasing real
 * interactive charts, Paprika-style panels, and live overlay math functions.
 *
 * The figures are typed in, not read from a report, and every tile says "Example"
 * on the page. They name no real holder, because the filings are not real either.
 * Note: two explicit `null` short observations demonstrate missing-data
 * hatching (missing data is never coerced to zero).
 */

export interface DemoSeriesPoint {
  date: string;
  price: number;
  shortPct: number | null;
  peerShortPct: number;
}

export interface DemoWaterfallItem {
  id: string;
  label: string;
  deltaPp: number;
  isTotal?: boolean;
}

export interface DemoSqueezeRow {
  code: string;
  name: string;
  sector: string;
  shortPct: number;
  change30d: number;
  dtc: number;
  spark: readonly number[];
}

export interface DemoTreemapSector {
  name: string;
  slug: string;
  weight: number;
  avgShortPct: number;
  leader: string;
  delta30d: number;
}

export interface DemoDivergenceRow {
  code: string;
  signal: string;
  filingType: "Appendix 3Y" | "Form 604" | "Form 603";
  actor: string;
  shortPct: number;
  shortDelta30d: number;
}

export const SHOWCASE_SNAPSHOT_LABEL = "Example figures, not reported positions";

export const DEMO_PLS_SERIES: readonly DemoSeriesPoint[] = [
  { date: "2026-08-03", price: 3.18, shortPct: 16.4, peerShortPct: 9.8 },
  { date: "2026-08-06", price: 3.12, shortPct: 16.8, peerShortPct: 10.0 },
  { date: "2026-08-10", price: 3.05, shortPct: 17.2, peerShortPct: 10.1 },
  { date: "2026-08-13", price: 2.98, shortPct: 17.9, peerShortPct: 10.4 },
  { date: "2026-08-17", price: 2.94, shortPct: 18.4, peerShortPct: 10.6 },
  { date: "2026-08-20", price: 2.89, shortPct: 18.9, peerShortPct: 10.9 },
  { date: "2026-08-24", price: 2.84, shortPct: 19.3, peerShortPct: 11.1 },
  { date: "2026-08-27", price: 2.91, shortPct: 19.8, peerShortPct: 11.3 },
  { date: "2026-08-31", price: 2.96, shortPct: 20.1, peerShortPct: 11.5 },
  { date: "2026-09-03", price: 2.88, shortPct: 20.4, peerShortPct: 11.8 },
  { date: "2026-09-07", price: 2.82, shortPct: 20.9, peerShortPct: 12.0 },
  { date: "2026-09-10", price: 2.79, shortPct: 21.3, peerShortPct: 12.1 },
  { date: "2026-09-14", price: 2.74, shortPct: 21.8, peerShortPct: 12.4 },
  { date: "2026-09-17", price: 2.71, shortPct: 22.1, peerShortPct: 12.6 },
  { date: "2026-09-21", price: 2.76, shortPct: null, peerShortPct: 12.7 },
  { date: "2026-09-24", price: 2.83, shortPct: null, peerShortPct: 12.5 },
  { date: "2026-09-28", price: 2.92, shortPct: 21.9, peerShortPct: 12.3 },
  { date: "2026-10-01", price: 3.04, shortPct: 21.4, peerShortPct: 12.0 },
  { date: "2026-10-05", price: 3.16, shortPct: 20.8, peerShortPct: 11.7 },
  { date: "2026-10-08", price: 3.24, shortPct: 20.1, peerShortPct: 11.3 },
  { date: "2026-10-12", price: 3.31, shortPct: 19.4, peerShortPct: 11.0 },
  { date: "2026-10-15", price: 3.27, shortPct: 19.6, peerShortPct: 11.1 },
  { date: "2026-10-19", price: 3.38, shortPct: 18.9, peerShortPct: 10.7 },
  { date: "2026-10-22", price: 3.49, shortPct: 18.2, peerShortPct: 10.3 },
  { date: "2026-10-26", price: 3.55, shortPct: 17.7, peerShortPct: 10.0 },
  { date: "2026-10-29", price: 3.46, shortPct: 18.0, peerShortPct: 10.2 },
  { date: "2026-11-02", price: 3.58, shortPct: 17.4, peerShortPct: 9.9 },
  { date: "2026-11-05", price: 3.64, shortPct: 16.9, peerShortPct: 9.6 },
  { date: "2026-11-09", price: 3.72, shortPct: 16.2, peerShortPct: 9.2 },
  { date: "2026-11-12", price: 3.68, shortPct: 16.5, peerShortPct: 9.4 },
  { date: "2026-11-16", price: 3.79, shortPct: 15.8, peerShortPct: 9.0 },
  { date: "2026-11-19", price: 3.86, shortPct: 15.1, peerShortPct: 8.7 },
  { date: "2026-11-23", price: 3.94, shortPct: 14.6, peerShortPct: 8.4 },
  { date: "2026-11-26", price: 3.88, shortPct: 14.9, peerShortPct: 8.5 },
  { date: "2026-11-30", price: 3.97, shortPct: 14.2, peerShortPct: 8.2 },
  { date: "2026-12-03", price: 4.05, shortPct: 13.8, peerShortPct: 7.9 },
];

export const DEMO_SECTOR_WATERFALL: readonly DemoWaterfallItem[] = [
  { id: "lithium", label: "Lithium", deltaPp: 2.35 },
  { id: "uranium", label: "Uranium", deltaPp: 1.42 },
  { id: "retail", label: "Retail", deltaPp: 0.88 },
  { id: "tech", label: "Tech", deltaPp: 0.46 },
  { id: "energy", label: "Energy", deltaPp: -0.35 },
  { id: "banks", label: "Banks", deltaPp: -0.62 },
  { id: "iron", label: "Iron Ore", deltaPp: -0.94 },
  { id: "net", label: "Net 30d", deltaPp: 3.2, isTotal: true },
];

export const DEMO_CORRELATION_TICKERS = ["PLS", "LTR", "MIN", "SYR", "BOE"] as const;

export const DEMO_CORRELATION_MATRIX: readonly (readonly number[])[] = [
  [1.0, 0.88, 0.74, 0.69, 0.41],
  [0.88, 1.0, 0.71, 0.64, 0.36],
  [0.74, 0.71, 1.0, 0.52, 0.28],
  [0.69, 0.64, 0.52, 1.0, 0.45],
  [0.41, 0.36, 0.28, 0.45, 1.0],
];

export const DEMO_TREEMAP_SECTORS: readonly DemoTreemapSector[] = [
  { name: "Materials & Lithium", slug: "materials", weight: 34, avgShortPct: 9.8, leader: "PLS", delta30d: 1.4 },
  { name: "Energy & Uranium", slug: "energy", weight: 21, avgShortPct: 7.9, leader: "BOE", delta30d: 1.1 },
  { name: "Consumer Discretionary", slug: "consumer-discretionary", weight: 16, avgShortPct: 6.4, leader: "CTD", delta30d: 0.6 },
  { name: "Information Tech", slug: "information-technology", weight: 12, avgShortPct: 5.1, leader: "ZIP", delta30d: -0.4 },
  { name: "Health Care", slug: "health-care", weight: 9, avgShortPct: 3.8, leader: "PNV", delta30d: -0.2 },
  { name: "Financials", slug: "financials", weight: 8, avgShortPct: 1.9, leader: "CBA", delta30d: -0.5 },
];

export const DEMO_SQUEEZE_RADAR: readonly DemoSqueezeRow[] = [
  { code: "BOE", name: "Boss Energy", sector: "Uranium", shortPct: 18.6, change30d: 2.1, dtc: 14.2, spark: [15.1, 15.8, 16.2, 16.9, 17.5, 18.1, 18.6] },
  { code: "PLS", name: "Pilbara Minerals", sector: "Lithium", shortPct: 13.8, change30d: -2.4, dtc: 9.6, spark: [19.4, 18.2, 17.4, 16.2, 15.1, 14.6, 13.8] },
  { code: "LTR", name: "Liontown Resources", sector: "Lithium", shortPct: 11.4, change30d: 0.9, dtc: 11.8, spark: [9.9, 10.2, 10.5, 10.8, 11.0, 11.2, 11.4] },
  { code: "SYR", name: "Syrah Resources", sector: "Graphite", shortPct: 12.1, change30d: 1.3, dtc: 16.4, spark: [10.4, 10.6, 10.9, 11.2, 11.5, 11.8, 12.1] },
  { code: "ZIP", name: "Zip Co", sector: "Fintech", shortPct: 6.9, change30d: -1.1, dtc: 4.8, spark: [8.4, 8.1, 7.9, 7.6, 7.3, 7.1, 6.9] },
];

export const DEMO_DIVERGENCE_FEED: readonly DemoDivergenceRow[] = [
  {
    code: "PLS",
    signal: "Director on-market purchase against elevated shorts",
    filingType: "Appendix 3Y",
    actor: "Non-Exec Director (+125,000 shs)",
    shortPct: 13.8,
    shortDelta30d: -2.4,
  },
  {
    code: "BOE",
    signal: "Substantial holder stepped up stake while shorts climbed",
    filingType: "Form 604",
    actor: "A fund manager (6.4% → 7.6%)",
    shortPct: 18.6,
    shortDelta30d: 2.1,
  },
  {
    code: "LTR",
    signal: "New substantial holder crossed 5% register threshold",
    filingType: "Form 603",
    actor: "A new holder (initial 5.2%)",
    shortPct: 11.4,
    shortDelta30d: 0.9,
  },
];

export const DEMO_AI_BRIEFS = {
  squeeze: {
    label: "Squeeze risk",
    headline: "PLS covering acceleration: 8.3pp unwind since September peak",
    bullets: [
      "ASIC short interest eased from 22.1% to 13.8% while price recovered +44% off August lows — classic forced-cover profile.",
      "9.6 days-to-cover at 20-day ADV leaves remaining bears sensitive to spodumene spot moves.",
      "On-market director buying (Appendix 3Y) reinforced register support during peak pessimism.",
    ],
    citations: ["ASIC Daily Short Report (T+4)", "ASX Appendix 3Y", "20d ADV Liquidity"],
  },
  divergence: {
    label: "Smart-money divergence",
    headline: "BOE shorts hit 18.6% as a fund manager raised its holding to 7.6%",
    bullets: [
      "High-conviction divergence: institutional register accumulation (Form 604) running directly counter to hedge-fund short additions (+2.1pp in 30d).",
      "14.2 days-to-cover places BOE in the top 5% of ASX liquidity-adjusted squeeze tension.",
      "Monitor next quarterly Honeymoon ramp-up release for a directional catalyst.",
    ],
    citations: ["ASX Form 604 Substantial Notice", "ASIC Short Series", "Shorted Divergence Engine"],
  },
  math: {
    label: "Overlay math signal",
    headline: "Rolling correlation flipped to −0.89 during cover rally",
    bullets: [
      "12-session short-interest Z-score dropped below −1.8σ as short covering accelerated.",
      "PLS vs LTR spread compressed 2.4pp — pair-trade positioning mean-reverting toward 90-day band.",
      "Exportable as YAML/JSON dashboard preset or reproducible Markdown research packet.",
    ],
    citations: ["Shorted Overlay Math Engine", "Dashboard Preset"],
  },
} as const;
