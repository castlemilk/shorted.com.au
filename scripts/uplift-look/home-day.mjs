// The home page's own reports: the hundred real names of 11 December, dated on from there, with the
// real three-month lines of the first ten. On 18 December Bannerman rises from 30th to 9th, Vulcan
// falls and Sunrise climbs; the reports of 8 and 10 December miss most of their filings.
import { upliftHomeRows, upliftHomeStocks } from "./gen.mjs";
const DAY = 864e5, r2 = (x) => Math.round(x * 100) / 100, iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const HOME_LAST = "2026-12-18";
const END = Date.parse(HOME_LAST), DATES = []; for (let i = 0; DATES.length < 2600; i++) { const d = new Date(END - i * DAY); if (d.getUTCDay() % 6) DATES.push(iso(d.getTime())); }
const NOW = { BMN: 13.03, VUL: 12.15, SRL: 8.7 }, BEFORE = { BMN: 8.76, VUL: 14.0, SRL: 6.7 }, GONE = ["2026-12-08", "2026-12-10"];
const rand = (seed) => { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x6d2b79f5 | 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }; };
const real = Object.fromEntries(upliftHomeRows.map((row) => [row.code, row.series]));
const lines = {};
/** Percent short, newest first, one a trading day. BJY was listed five weeks ago. */
function line(stock, at) {
  return (lines[stock.code] ??= (() => {
    const now = NOW[stock.code] ?? stock.pct, next = rand(stock.code), out = [now, BEFORE[stock.code] ?? r2(now + (next() - 0.5) * 0.16)]; let drift = 0;
    const history = real[stock.code], last = history?.days.at(-1), scale = history ? out[1] / history.values.at(-1) : 1;
    const reach = now * (0.25 + next() * 0.7), swing = 20 + next() * 60;
    for (let i = 2; i < (stock.code === "BJY" ? 25 : 2600); i++) {
      const back = Math.round((END - Date.parse(DATES[i])) / DAY) - 1;
      if (history && back < last) { const k = history.days.findIndex((d) => d >= last - back); out.push(r2(history.values[k] * scale)); continue; }
      drift = drift * 0.9 + (next() - 0.5) * 0.12; const trend = Math.sin(i / swing) * reach * 0.35 + (stock.change ?? 0) * Math.min(1, i / 63) * -1;
      out.push(r2(Math.max(0.2, Math.min(22, out[1] + trend + drift * 2))));
    }
    return out;
  })()).at(at);
}
const value = (stock, i) => { const v = line(stock, i); return v === undefined ? undefined : GONE.includes(DATES[i]) && stock.rank % 9 ? r2(v * 0.55) : v; };
const ISSUED = 1.2e9, point = (stock, i) => ({ timestamp: DATES[i] + "T00:00:00Z", shortPosition: value(stock, i), reportedShortPositions: Math.round((ISSUED * value(stock, i)) / 100), totalProductInIssue: ISSUED });
const SPANS = { "1m": 22, "3m": 65, "6m": 128, "1y": 250, "2y": 500, "5y": 1250, max: 2600 };
export function topShorts({ period = "3m", limit = 10, offset = 0, summaryOnly, summary_only }) {
  const span = SPANS[String(period).toLowerCase()] ?? 65, step = Math.max(1, Math.ceil(span / 60));
  const ranked = [...upliftHomeStocks].sort((a, b) => value(b, 0) - value(a, 0)).slice(+offset, +offset + +limit);
  return { offset: +offset + ranked.length, timeSeries: ranked.map((stock) => {
    const points = []; if (!summaryOnly && !summary_only) for (let i = 0; i < span; i += step) if (value(stock, i) !== undefined) points.push(point(stock, i)); points.reverse();
    const by = [...points].sort((a, b) => a.shortPosition - b.shortPosition);
    return { productCode: stock.code, name: stock.name, latestShortPosition: value(stock, 0), industry: stock.industry ?? "", points, min: by[0], max: by.at(-1) };
  }) };
}
export function marketByDate({ date, limit = 50 }) {
  const i = DATES.indexOf(date); if (i < 0) return null;
  const stocks = upliftHomeStocks.filter((stock) => value(stock, i) !== undefined).map((stock) => {
    const price = 2 + rand(stock.code + "p")() * 30 * (1 + 0.1 * Math.sin((i + stock.rank) / 9));
    return { productCode: stock.code, name: stock.name, percentageShorted: value(stock, i), totalProductInIssue: ISSUED, reportedShortPositions: Math.round((ISSUED * value(stock, i)) / 100), industry: stock.industry ?? "", marketCap: price * ISSUED, daysToCover: r2(value(stock, i) * (0.6 + rand(stock.code)())), securityType: "ordinary" };
  });
  stocks.push({ productCode: "GEAR", name: "BetaShares Geared Fund", percentageShorted: 15.4, totalProductInIssue: 1e7, securityType: "etf" });
  stocks.sort((a, b) => b.percentageShorted - a.percentageShorted);
  return { date, stocks: stocks.slice(0, +limit), totalCount: 781, previousDate: DATES[i + 1], nextDate: DATES[i - 1] ?? "" };
}
