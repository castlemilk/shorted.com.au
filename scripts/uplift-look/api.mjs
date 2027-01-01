// A stand-in API with made-up figures: every call answers a message whose fields are filled by
// name. Used only by look.sh, on the rig, over loopback.
import http from "node:http";
import { appendFileSync } from "node:fs";
import { all } from "./gen.mjs";
import { places } from "./places.mjs";
import { members, stream } from "./members.mjs";
import { marketByDate, topShorts } from "./home-day.mjs";
import { marketMoves, marketNews, reports } from "./latest.mjs";
const services = {}; for (const m of all) for (const v of Object.values(m)) if (v?.kind === "service") services[v.typeName] = v;
const CODES = ["BHP", "PLS", "WTC", "DMP", "IEL", "GYG", "LOT", "BOE", "PDN", "LTR", "MIN", "IGO", "FLT", "TWE", "NAN", "PNV", "CTD", "SYR", "LYC", "ILU", "JBH", "BEN", "BOQ", "RIO", "CBA", "NXT", "XRO", "CUV", "KAR", "STX", "SGR", "WEB"];
const NAMES = ["BHP Group", "Pilbara Minerals", "WiseTech Global", "Domino's Pizza", "IDP Education", "Guzman y Gomez", "Lotus Resources", "Boss Energy", "Paladin Energy", "Liontown Resources", "Mineral Resources", "IGO Limited", "Flight Centre Travel Group", "Treasury Wine Estates", "Nanosonics", "PolyNovo", "Corporate Travel Management", "Syrah Resources", "Lynas Rare Earths", "Iluka Resources", "JB Hi-Fi", "Bendigo and Adelaide Bank", "Bank of Queensland", "Rio Tinto", "Commonwealth Bank of Australia", "NEXTDC", "Xero", "Clinuvel Pharmaceuticals", "Karoon Energy", "Strike Energy", "The Star Entertainment Group", "Web Travel Group"];
// What is wrong today (LOOK_MODE): fail (every call refused), some (every third kind of call
// refused), empty (answers with nothing in them), partial (fields missing here and there), stale
// (reports 40 days old), slow (each call takes 3 s), long (long company names).
let MODE = process.env.LOOK_MODE ?? ""; const PORT = Number(process.env.LOOK_API_PORT ?? 9092), LAST = Date.UTC(2026, 11, 11) - (MODE === "stale" ? 40 : 0) * 864e5;
if (MODE === "long") NAMES.forEach((name, i) => { NAMES[i] = `${name} Australasian Resources and Infrastructure Holdings Limited`; });
const ONE = (process.env.LOOK_CALLS ?? "").split(",");
const day = (i) => new Date(LAST - i * 864e5).toISOString().slice(0, 10);
const n = (i, name) => { let h = 2166136261; for (const c of name + "|" + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function text(name, i, parent) {
  const f = name.toLowerCase();
  if (/(_code|^code|ticker|symbol)$/.test(f)) return /state/.test(f) ? ["VIC", "NSW", "QLD"][i % 3] : /index/.test(f) ? "XJO" : CODES[i % CODES.length];
  if (/state$/.test(f)) return ["VIC", "NSW", "QLD"][i % 3];
  if (/url|link|href|website/.test(f)) return "https://example.com/" + i;
  if (/(dates?|_at|_day|since|from|to|through|as_of|published|updated|timestamp|month)$/.test(f)) return day(i);
  if (/strategy_id$|^strategy$/.test(f) || (f === "id" && /strateg/.test(parent)) || (f === "slug" && /strateg/.test(parent))) return ["canslim", "minervini-trend-template", "graham-turner", "momentum-breakout"][i % 4];
  if (/quarter$/.test(f)) return "2026-Q3";
  if (/period$/.test(f)) return day(i * 30);
  if (/slug$/.test(f)) return "sample-" + i;
  if (/industry|sector/.test(f)) return ["Materials", "Energy", "Software & Services"][i % 3];
  if (/party/.test(f)) return ["Labor", "Liberal", "Greens"][i % 3];
  if (/postcode/.test(f)) return "3030";
  if (/email/.test(f)) return "a@example.com";
  if (/name|title|headline|company|label/.test(f)) return NAMES[i % NAMES.length];
  if (/json$/.test(f)) return "";
  if (/id$|key$/.test(f)) return parent + "-" + i;
  return "sample";
}
function scalar(field, i, parent) {
  const name = field.name;
  switch (field.scalar) {
    case 9: return text(name, i, parent);
    case 8: return !/redact|truncat|error|withheld|gap|stale|delist/.test(name);
    case 12: return "";
    case 1: case 2: if (inSeries) return r2((/pct|percent|yield|rate|share|change|ratio|short_position$|position_percent/.test(name) ? 2 + n(1, parent + name) * 8 : /price|close|open|high|low/.test(name) ? 5 + n(1, parent + name) * 40 : 2e5 + n(1, parent + name) * 8e5) * walk(parent + name, i)); return Math.round((/pct|percent|yield|rate|share|change|ratio|short_position$|position_percent/.test(name) ? n(i, name) * 14 + (/change/.test(name) ? -6 : 0.5) : /price|close|open|high|low/.test(name) ? n(i, name) * 40 + 2 : n(i, name) * 900000 + 1000) * 100) / 100;
    case 3: case 4: case 6: case 16: case 18: return String(/time|_at$|ms$/.test(name) ? LAST - i * 864e5 : Math.round(n(i, name) * 9e7) + 1000);
    default: return /year$/.test(name) ? 2026 - i : Math.round(n(i, name) * 60) + 1;
  }
}
const COUNT = 8;
// Trading days back from the last report, and a slow walk, so a series draws like one.
const DAYS = []; for (let i = 0; DAYS.length < 1300; i++) { const d = new Date(LAST - i * 864e5); if (d.getUTCDay() % 6) DAYS.push(d.toISOString().slice(0, 10)); }
const walks = {};
function walk(seed, i) {
  const w = (walks[seed] ??= (() => { let v = 1, d = 0; return Array.from({ length: 1300 }, (_, k) => { d = d * 0.8 + (n(k, seed) - 0.5) * 0.022; v = Math.max(0.35, v * (1 + d) + (1 - v) * 0.012); return v; }); })());
  return w[i % 1300];
}
const r2 = (x) => Math.round(x * 100) / 100;
function pricePoint(code, i) {
  const base = 6 + n(1, code) * 50, at = (k) => base * walk(code + "p", k), close = at(i), open = at(i + 1), wide = 1 + n(i, code + "w") * 0.012;
  return { stockCode: code, date: DAYS[i] + "T00:00:00Z", open: r2(open), close: r2(close), high: r2(Math.max(open, close) * wide), low: r2(Math.min(open, close) / wide), volume: String(Math.round(1e6 + n(i, code + "v") * 5e6)), adjustedClose: r2(close), change: r2(close - open), changePercent: r2((close / open - 1) * 100) };
}
function shortPoint(code, i) {
  const issue = 1.2e9, pct = r2((15 - Math.max(0, CODES.indexOf(code)) * 0.38) * walk(code + "s", i) / walk(code + "s", 0));
  return { timestamp: DAYS[i] + "T00:00:00Z", shortPosition: pct, reportedShortPositions: Math.round(issue * pct / 100), totalProductInIssue: issue };
}
let asked = "", span = 250, inSeries = false;
function sample(desc, i, depth, parent = "x") {
  if (desc.typeName === "google.protobuf.Timestamp") return day(i) + "T00:00:00Z";
  if (desc.typeName === "google.protobuf.Struct") return {};
  if (/marketdata.*\.StockPrice$/.test(desc.typeName)) return pricePoint(asked || CODES[0], i);
  if (/\.TimeSeriesPoint$/.test(desc.typeName)) return shortPoint(asked || CODES[0], i);
  if (/\.TimeSeriesData$/.test(desc.typeName)) {
    const code = depth === 0 && asked ? asked : CODES[i % CODES.length], at = CODES.indexOf(code);
    // A list carries the short history a row draws; one stock carries the period asked for.
    const points = Array.from({ length: depth === 0 ? span : 60 }, (_, k) => shortPoint(code, k)).reverse();
    const by = [...points].sort((a, b) => a.shortPosition - b.shortPosition);
    return { productCode: code, name: NAMES[at] ?? code, latestShortPosition: points.at(-1).shortPosition, points, min: by[0], max: by.at(-1), industry: ["Materials", "Energy", "Software & Services", "Consumer Services", "Banks"][Math.max(0, at) % 5], totalObservations: points.length, downsampled: false };
  }
  const out = {}; const oneofs = new Set();
  if (depth > 6) return out;
  for (const f of desc.fields) {
    if (MODE === "partial" && !/code$|^name$|^id$|slug$/.test(f.name) && n(i, desc.typeName + f.name) < 0.35) continue;
    if (f.oneof && !f.proto?.proto3Optional) { if (oneofs.has(f.oneof)) continue; oneofs.add(f.oneof); }
    const one = (k) => f.message ? sample(f.message, k, depth + 1, f.name) : f.enum ? (f.enum.values[Math.min(1 + (k % Math.max(1, f.enum.values.length - 1)), f.enum.values.length - 1)].name) : scalar(f, k, f.name);
    if (f.fieldKind === "list") { const many = f.message ? (/TimeSeriesData$/.test(f.message.typeName) ? CODES.length : /points|series|history|prices/.test(f.name) && depth < 4 ? (/StockPrice$|TimeSeriesPoint$/.test(f.message.typeName) ? span : 90) : depth > 2 ? 3 : COUNT) : 3; const was = inSeries; inSeries ||= many >= 60 && !/TimeSeriesData$/.test(f.message.typeName); let l = Array.from({ length: many }, (_, k) => one(k)); inSeries = was; if (many >= 60 && !/TimeSeriesData$/.test(f.message.typeName)) l = l.reverse(); out[f.jsonName] = l; }
    else if (f.fieldKind === "map") { out[f.jsonName] = {}; }
    else out[f.jsonName] = one(i);
  }
  return out;
}
const cache = {};
const SPANS = { "1d": 2, "1w": 5, "1m": 22, "3m": 65, "6m": 128, "1y": 250, "2y": 500, "5y": 1250, "10y": 1250, max: 1250 };
http.createServer((q, r) => {
  let body = ""; q.on("data", (c) => (body += c)); q.on("end", async () => {
    if (MODE === "slow" && !q.url.startsWith("/__mode")) await new Promise((d) => setTimeout(d, 3000));
    let path = q.url.split("?")[0];
    // journeys.mjs breaks and mends the service while a page is open.
    if (path.startsWith("/__mode/")) { MODE = path.slice(8); return r.end(MODE); }
    // The chart's own read: a plain address in front of the same call.
    const plain = /^\/edge\/v1\/stock\/([^/]+)\/data$/.exec(path);
    if (plain) { path = "/shorts.v1alpha1.StockService/GetStockData"; body = JSON.stringify({ productCode: plain[1], period: new URL(q.url, "http://x").searchParams.get("period") ?? "1y" }); }
    const [, service, method] = path.split("/");
    const m = services[service]?.methods.find((x) => x.name === method);
    let ask = {}; try { ask = JSON.parse(body || new URL(q.url, "http://x").searchParams.get("message") || "{}"); } catch {}
    const code = String(ask.stockCode ?? ask.productCode ?? ask.code ?? "").toUpperCase();
    const period = String(ask.period ?? "1y").toLowerCase();
    r.setHeader("content-type", "application/json");
    if (MODE === "fail" || (MODE === "some" && n(1, path) < 0.34)) { r.statusCode = 503; return r.end('{"code":"unavailable","message":"stand-in outage"}'); }
    // one: each stock has one call that fails, the n-th of LOOK_CALLS for the n-th stock.
    if (MODE === "one" && code && method === ONE[CODES.indexOf(code)]) { r.statusCode = 503; return r.end('{"code":"unavailable","message":"stand-in outage"}'); }
    if (process.env.LOOK_LOG) appendFileSync(process.env.LOOK_LOG, `${method} ${code}\n`);
    if (MODE === "empty" && !/GetMySubscription|oauth/.test(path)) return r.end("{}");
    const query = Object.fromEntries(new URL(q.url, "http://x").searchParams);
    if (MODE !== "stale" && (method === "GetTopShorts" || path === "/edge/v1/top-shorts")) return r.end(JSON.stringify(topShorts(method === "GetTopShorts" ? ask : query)));
    if (MODE !== "stale" && (method === "GetMarketByDate" || path === "/edge/v1/market-by-date")) { const answer = marketByDate(method === "GetMarketByDate" ? ask : query); if (answer) return r.end(JSON.stringify(answer)); r.statusCode = 404; return r.end('{"code":"not_found"}'); }
    const latest = { GetMarketNews: marketNews, ListReports: reports, ListMarketMoves: marketMoves }[method ?? ""] ?? (path === "/edge/v1/news/market" ? marketNews : null);
    if (latest && MODE !== "stale" && !ask.stockCode) return r.end(JSON.stringify(latest()));
    if (path === "/chat.v1.ChatService/SendMessage") return void stream(r);
    const set = members(path, ask, q.headers) ?? places(method, ask);
    if (set) return r.end(JSON.stringify(set));
    if (method === "GetMultipleStockPrices") return r.end(JSON.stringify({ prices: Object.fromEntries((ask.stockCodes ?? []).map((c) => { const now = pricePoint(c, 0), was = pricePoint(c, 1).close; return [c, { ...now, change: r2(now.close - was), changePercent: r2((now.close / was - 1) * 100) }]; })) }));
    if (!m) return r.end("{}");
    // An unknown stock is unknown, as on the real API.
    if (code.startsWith("ZZ")) { r.statusCode = 404; return r.end('{"code":"not_found","message":"no such stock"}'); }
    r.end((cache[path + code + period] ??= (() => {
      asked = code; span = SPANS[period] ?? 250;
      const answer = sample(m.output, 0, 0);
      if (code) for (const k of ["productCode", "stockCode", "code"]) if (typeof answer[k] === "string") answer[k] = code;
      if (code) for (const k of ["name", "companyName"]) if (typeof answer[k] === "string") answer[k] = NAMES[CODES.indexOf(code)] ?? code;
      asked = ""; return JSON.stringify(answer);
    })()));
  });
}).listen(PORT, "127.0.0.1");
