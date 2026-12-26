// Councils drawn on the real suburb shapes: every suburb goes to the nearest of 79 centres, and
// all figures are made up. Same lengths and codes as the real service answers with.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const geo = join(dirname(fileURLToPath(import.meta.url)), "../../web/public/geo/suburbs");
const NAMES = "Alpine,Ararat,Ballarat,Banyule,Bass Coast,Baw Baw,Bayside,Benalla,Boroondara,Brimbank,Buloke,Campaspe,Cardinia,Casey,Central Goldfields,Colac Otway,Corangamite,Darebin,East Gippsland,Frankston,Gannawarra,Glen Eira,Glenelg,Golden Plains,Greater Bendigo,Greater Dandenong,Greater Geelong,Greater Shepparton,Hepburn,Hindmarsh,Hobsons Bay,Horsham,Hume,Indigo,Kingston,Knox,Latrobe,Loddon,Macedon Ranges,Manningham,Mansfield,Maribyrnong,Maroondah,Melbourne,Melton,Merri-bek,Mildura,Mitchell,Moira,Monash,Moonee Valley,Moorabool,Mornington Peninsula,Mount Alexander,Moyne,Murrindindi,Nillumbik,Northern Grampians,Port Phillip,Pyrenees,Queenscliffe,South Gippsland,Southern Grampians,Stonnington,Strathbogie,Surf Coast,Swan Hill,Towong,Wangaratta,Warrnambool,Wellington,West Wimmera,Whitehorse,Whittlesea,Wodonga,Wyndham,Yarra,Yarra Ranges,Yarriambiack".split(",");
const slugOf = (name) => name.toLowerCase().replace(/ /g, "-");
const h = (i, seed) => { let x = 2166136261; for (const c of seed + "|" + i) x = Math.imul(x ^ c.charCodeAt(0), 16777619); x = Math.imul(x ^ (x >>> 15), 2246822507); return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };
const round = (x, dp = 1) => Number(x.toFixed(dp));
const states = {};
function load(code) {
  return (states[code] ??= (() => {
    const topo = JSON.parse(readFileSync(join(geo, `${code}.topojson`), "utf8"));
    const { scale = [1, 1], translate = [0, 0] } = topo.transform ?? {};
    const starts = topo.arcs.map(([p]) => [p[0] * scale[0] + translate[0], p[1] * scale[1] + translate[1]]);
    const suburbs = Object.values(topo.objects)[0].geometries.map((g) => {
      const at = (g.arcs ?? []).flat(Infinity).map((a) => starts[a < 0 ? ~a : a]);
      const mean = (k) => at.reduce((sum, p) => sum + p[k], 0) / (at.length || 1);
      return { sal: String(g.id), name: g.properties.SAL_NAME21, x: mean(0), y: mean(1) };
    }).sort((a, b) => a.sal.localeCompare(b.sal));
    const names = code === "VIC" ? NAMES : NAMES.slice(0, 40);
    const seeds = names.map((name, i) => (name === "Wyndham" && suburbs.find((s) => s.name === "Werribee")) || suburbs[Math.floor(((i + 0.5) / names.length) * suburbs.length)]);
    for (const s of suburbs) s.lga = seeds.reduce((best, seed, i) => { const d = (seed.x - s.x) ** 2 + (seed.y - s.y) ** 2; return d < best[0] ? [d, i] : best; }, [Infinity, 0])[1];
    const councils = names.map((name, i) => {
      const mine = suburbs.filter((s) => s.lga === i), population = Math.round(4000 + h(i, "pop") ** 2 * 320000), areaSqkm = Math.round(40 + h(i, "area") * 6000);
      return {
        lgaCode: String(20110 + i * 90), slug: slugOf(name), displayName: name, kind: "council", stateCode: code, population, erpYear: 2025, popGrowthPct: round(h(i, "g") * 5 - 0.8),
        areaSqkm, densityPerSqkm: round(population / areaSqkm), memberSuburbCount: mine.length, councilHouseMedian: Math.round(380 + h(i, "m") * 1900) * 1000, councilHouseMedianPeriod: "2024-25",
        fagPerResident: round(30 + h(i, "f") * 700, 2), fagYear: "2025-26", approvalsPer1000: round(1 + h(i, "a") * 14), approvalsThrough: "2026-09", seifaIrsadDecile: 1 + Math.floor(h(i, "s") * 10),
        ...(i % 7 ? { floodSharePct: round(h(i, "fl") * 18) } : {}), ...(i % 5 ? { bushfireSharePct: round(h(i, "b") * 60) } : {}), ...(i % 3 ? { priceDropShare: round(h(i, "d") * 0.3, 3) } : {}), dataThrough: "2026-09-30",
      };
    });
    return { suburbs, councils };
  })());
}
const mask = (n) => Buffer.alloc(Math.ceil(n / 8)).toString("base64");
const years = Array.from({ length: 12 }, (_, i) => 2014 + i);
const series = (measure, unit, frequency, points) => ({ measure, unit, frequency, source: "Sample", sourceLicence: "CC-BY-4.0", points });
export function places(method, ask) {
  const code = ask.stateCode;
  if (!/^(GetSuburbIndex|GetSuburbMetricColumns|ListCouncils|GetCouncilProfile)$/.test(method) || !/^(VIC|NSW|QLD)$/.test(code)) return null;
  const { suburbs, councils } = load(code);
  if (method === "GetSuburbIndex") return { indexVersion: "sample", suburbs: suburbs.map((s) => ({ salCode: s.sal, salName: s.name, postcode: "3030" })) };
  if (method === "GetSuburbMetricColumns") return {
    indexVersion: "sample",
    columns: (ask.metricKeys ?? []).map((metricKey) => ({
      metricKey, nullMask: mask(suburbs.length),
      values: suburbs.map((s, i) => metricKey === "lga_code" ? Number(councils[s.lga].lgaCode) : /decile/.test(metricKey) ? 1 + Math.floor(h(i, metricKey) * 10) : /price|median/.test(metricKey) ? Math.round(300 + h(i, metricKey) * 1700) * 1000 : round(h(i, metricKey) * 60)),
    })),
  };
  const stamp = "2026-12-10T00:00:00Z";
  if (method === "ListCouncils") return { councils: [...councils].sort((a, b) => b.population - a.population), lgaVintage: "ABS ASGS LGA 2024", priceDropsAsOf: stamp, priceDropsDataThrough: stamp };
  const at = Math.max(0, councils.findIndex((c) => c.slug === ask.slug)), summary = councils[at];
  const own = suburbs.filter((s) => s.lga === at), centre = own[0];
  const away = (c) => { const s = suburbs.find((x) => x.lga === c); return (s.x - centre.x) ** 2 + (s.y - centre.y) ** 2; };
  const near = councils.map((_, i) => i).filter((i) => i !== at && suburbs.some((x) => x.lga === i)).sort((a, b) => away(a) - away(b)).slice(0, 6);
  const edge = suburbs.filter((s) => s.lga === near[0]).slice(0, 3);
  const row = (s, i, dominant) => ({
    salCode: s.sal, salName: s.name, postcode: String(3024 + (i % 9)), population: Math.round(300 + h(i, "sp") * 60000), share: dominant ? 1 : 0.12, dominant,
    ...(i % 4 ? { vgMedian: Math.round(520 + h(i, "vm") * 500) * 1000, vgMedianPeriod: "2026-06-30" } : { vgMedianPeriod: "" }),
    floodSharePct: round(h(i, "x") * 30), bushfireSharePct: round(h(i, "y") * 30), waterSharePct: round(h(i, "z") * 8), seifaIrsadDecile: 1 + Math.floor(h(i, "q") * 10),
  });
  const members = [...own.map((s, i) => row(s, i, true)), ...edge.map((s, i) => row(s, i + 50, false))].sort((a, b) => b.population - a.population);
  const rep = (name, member, party, partyAb, populationShare, suburbCount) => ({ name, member, party, partyAb, populationShare, suburbCount });
  const annual = (from, by) => years.map((y, i) => ({ period: `${y}-06-30`, periodLabel: String(y), value: Math.round(from * by ** i) }));
  const fin = (from, by) => years.map((y, i) => ({ period: `${y}-06-30`, periodLabel: `${y - 1}-${String(y).slice(2)}`, value: Math.round(from * by ** i) }));
  const months = (seed, base) => Array.from({ length: 48 }, (_, i) => { const d = new Date(Date.UTC(2022, 9 + i + 1, 0)).toISOString(); return { period: d.slice(0, 10), periodLabel: d.slice(0, 7), value: Math.round(base * (0.6 + h(i, seed) * 0.8)) }; });
  return { profile: {
    council: { lgaCode: summary.lgaCode, lgaName: summary.displayName, stateCode: code, areaSqkm: summary.areaSqkm, population: summary.population, fedFagAud: 31200000, fedFagYear: "2025-26", avgRates: 1890, opSurplusRatio: 6.4, assetRenewalRatio: 92.5, finSource: "vic_lgprf", finYear: "2024-25", slug: summary.slug, displayName: summary.displayName, kind: "council", erpYear: 2025, popGrowthPct: summary.popGrowthPct, medianAge: 33, medianHhdIncome: 1921, pctRented: 28.4, medianWeeklyRent: 370, medianMortgageMonthly: 1902, avgHouseholdSize: 3, seifaIrsadDecile: 6, seifaIrsdDecile: 5, website: "https://example.com", wikidataQid: "", councilHouseMedian: summary.councilHouseMedian, councilHouseMedianPeriod: "2024-25" },
    summary, lgaVintage: "ABS ASGS LGA 2024", factsAsOf: "2026-12-01", suburbs: members,
    series: [series("erp", "persons", "annual", annual(200000, 1.045)), series("house_median_price", "AUD", "fy", fin(420000, 1.06)), series("attached_median_price", "AUD", "fy", fin(310000, 1.045)), series("dwelling_approvals_total", "count", "monthly", months("t", 420)), series("dwelling_approvals_houses", "count", "monthly", months("t", 330)), series("fag_total_aud", "AUD", "fy", fin(14000000, 1.07))],
    rollup: { memberSuburbs: members.length, dominantSuburbs: own.length, floodSharePct: 6.2, floodCoveredSuburbs: own.length, bushfireSharePct: 14.1, bushfireCoveredSuburbs: own.length, waterSharePct: 1.3, waterCoveredSuburbs: own.length, pricedSuburbs: Math.round(own.length * 0.7), medianMin: 521000, medianMax: 998000, medianOfMedians: 702000 },
    federalElectorates: [rep("Lalor", "Sam Sample", "Australian Labor Party", "ALP", 0.62, 9), rep("Gellibrand", "Kim Sample", "Australian Labor Party", "ALP", 0.38, 6)],
    stateDistricts: [rep("Werribee", "Robin Sample", "Australian Labor Party", "ALP", 0.41, 6), rep("Tarneit", "Jo Sample", "Liberal Party", "LIB", 0.33, 4), rep("Laverton", "Alex Sample", "Greens", "GRN", 0.26, 5)],
    priceDrops: { droppedListingCount: 118, trackedListingCount: 942, droppedShare: 0.125, medianDropPct: 4.3, suburbsTracked: own.length, asOf: stamp, dataThrough: stamp, suburbs: members.filter((m) => m.dominant).slice(0, 6).map((m, i) => ({ salCode: m.salCode, salName: m.salName, postcode: m.postcode, droppedListingCount: 22 - i * 3, trackedListingCount: 150 - i * 12, droppedShare: round((22 - i * 3) / (150 - i * 12), 3), medianDropPct: round(5 - i * 0.4) })) },
    neighbours: near.map((i, k) => ({ lgaCode: councils[i].lgaCode, slug: councils[i].slug, displayName: councils[i].displayName, kind: "council", stateCode: code, sharesBorder: k < 5, sharedSuburbs: k % 3 })),
  } };
}
