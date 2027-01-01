// Made-up news, reports and market moves of the last week, as long as real ones get.
const NOW = Date.now(), iso = (hours) => new Date(NOW - hours * 36e5).toISOString(), day = (hours) => iso(hours).slice(0, 10);
const NEWS = [
  ["BMN", "asx", "Change in substantial holding", 7, true],
  ["BMN", "kalkine", "Bannerman Energy (ASX:BMN) Shares Climb as Short Sellers Cover Before the Etango Decision - Kalkine Media", 9],
  ["LYC", "livewire", "Three miners that fund managers bought while everyone else was betting against them", 12],
  ["ZZZ", "stockhead", "Small caps: a quiet start to the year", 3],
  ["DMP", "afr", "Domino's Pizza franchisees ask for longer leases as store closures spread to Japan and France", 30],
  ["PLS", "market_index", "Evening wrap", 33],
  ["BOE", "asx", "Quarterly Activities Report", 40],
  ["GYG", "motleyfool", "Why Guzman y Gomez shares are sinking 7% today", 52],
  ["CBA", "google_news", "Commonwealth Bank trims fixed home loan rates for the second time in a month", 55],
  ["IEL", "stockhead", "IDP Education counts the cost of fewer student visas", 74],
  ["TLX", "kalkine", "Telix gets a date with the US regulator", 90],
];
export const marketNews = () => ({ articles: NEWS.map(([stockCode, source, headline, hours, hot], i) => ({ id: `news-${i}`, stockCode, source, headline, url: `https://example.com/news/${i}`, publishedAt: iso(hours), isPriceSensitive: !!hot, summary: "", relevanceScore: 0.9, syndicationCount: 1 })), totalCount: NEWS.length });
const REPORTS = [
  ["2026-W53", "weekly", "BMN's 9-week short build hits 17.12% of its shares as uranium bears double down and lithium shorts go home for the holidays", 26],
  ["2026-12", "monthly", "December: lithium shorts retreat, uranium shorts do not", 50],
  ["2026-W52", "weekly", "Short sellers leave Pilbara Minerals for the third week running", 194],
  ["2026", "yearly", "2026 in short selling", 220],
  ["2026-W51", "weekly", "Domino's joins the ten most shorted", 362],
];
export const reports = () => ({ reports: REPORTS.map(([slug, reportType, headline, hours]) => ({ slug, reportType, headline, summary: "A made-up summary.", reportDate: day(hours), maxShortPct: 17.12, maxShortCode: "BMN", totalStocksShorted: 612, qualityScore: 0.9, topCodes: ["BMN", "PLS", "DMP"] })) });
export const marketMoves = () => ({ moves: [["stock", "PDN", "Paladin Energy", "up", 11.4, "Paladin jumps 11% after it lifts its output guidance at Langer Heinrich", 5], ["index", "", "", "down", -2.1, "ASX 200 has its worst day since October as the big banks fall", 80]].map(([kind, stockCode, companyName, direction, changePct, headline, hours], i) => ({ moveKey: `sample-${i}`, kind, stockCode, companyName, indexCode: kind === "index" ? "XJO" : "", direction, changePct, hasChangePct: true, headline, summary: "A made-up note.", significance: 4, observedAt: iso(hours), marketDate: day(hours), revision: 1, publishedAt: iso(hours), updatedAt: iso(hours) })) });
