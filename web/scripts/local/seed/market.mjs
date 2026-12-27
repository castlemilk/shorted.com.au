// Prices and short positions for the local stack: 176 real ASX codes with made-up figures that
// move the way real ones do. The same day always gives the same figures.

import { readFileSync } from "node:fs";
import { chance, dayBefore, isoDay, pick, tradingDays } from "./random.mjs";

/** [code, name, ASIC's name for it, industry group, market value in AUD, 1 = heavily shorted] */
export const COMPANIES = JSON.parse(
  readFileSync(new URL("./companies.json", import.meta.url), "utf8"),
).map(([code, name, listed, industry, value, heavy]) => ({ code, name, listed, industry, value, heavy: heavy === 1 }));

const YEARS = 5;
/** ASIC publishes a day's positions four trading days later. */
const REPORT_LAG = 4;

// The awkward stocks. Each is a shape that has broken a page before, or could.
export const ODD = {
  /** Listed eight months ago: every long chart starts part way. */
  newlyListed: "WA1",
  /** Shares on issue rose by a quarter five weeks ago, so its change is not comparable. */
  placement: ["GMD", "LTR", "ZIP"],
  /** Ten shares became one four months ago. */
  consolidation: "SYR",
  /** In a trading halt for six weeks: no recent price. */
  suspended: "APX",
  /** ASIC left it out for three weeks. */
  gap: "LIC",
};

/** A slow walk around 1 that remembers which way it was going, newest value last. */
function walk(seed, length, step, pull) {
  const values = new Float64Array(length);
  let value = 1;
  let drift = 0;
  for (let i = 0; i < length; i++) {
    drift = drift * 0.86 + (chance(seed, i) - 0.5) * step;
    value = Math.max(0.12, value * (1 + drift) + (1 - value) * pull);
    values[i] = value;
  }
  const last = values[length - 1];
  return values.map((v) => v / last);
}

export function marketDays(today) {
  const days = tradingDays(dayBefore(today, 365 * YEARS), dayBefore(today, 1));
  return { days, reported: days.slice(0, days.length - REPORT_LAG + 1) };
}

/** What each stock looks like today: price, shares on issue, percent short. */
export function companyFigures({ code, value, heavy }, rank) {
  // The most shorted fall away from the top the way ASIC's own ranking does.
  const percent = heavy
    ? 17.2 * Math.exp(-0.034 * rank) + chance(code, "level") * 0.6
    : 0.08 + 3.9 * chance(code, "level") ** 2.2;
  const price = Math.min(420, Math.max(0.09, (value / 1e9) ** 0.55 * (2.2 + chance(code, "price") * 9)));
  return { percent, price, issued: Math.round(value / price) };
}

export function stockHistory(company, rank, { days, reported }) {
  const { code } = company;
  const { percent, price, issued } = companyFigures(company, rank);
  const shortWalk = walk(`${code} short`, days.length, company.heavy ? 0.011 : 0.03, 0.004);
  const priceWalk = walk(`${code} price`, days.length, 0.018, 0.0012);
  const back = (n) => days.length - n;
  const first = code === ODD.newlyListed ? back(168) : 0;
  const lastPrice = code === ODD.suspended ? back(30) : days.length;

  const shorts = [];
  const prices = [];
  for (let i = first; i < days.length; i++) {
    let shares = issued;
    if (ODD.placement.includes(code) && i < back(25)) shares = Math.round(issued / 1.25);
    // Before a consolidation there were ten times the shares at a tenth of the price.
    const old = code === ODD.consolidation && i < back(84) ? 10 : 1;
    shares *= old;
    if (i < reported.length && !(code === ODD.gap && i > back(60) && i < back(45))) {
      const pct = Math.min(28, percent * shortWalk[i]);
      shorts.push([days[i], Math.round((shares * pct) / 100), shares, Math.round(pct * 1e6) / 1e6]);
    }
    if (i >= lastPrice) continue;
    const adjusted = price * priceWalk[i];
    const close = adjusted / old;
    const open = (i > first ? (price * priceWalk[i - 1]) / old : close) * (1 + (chance(code, `o${i}`) - 0.5) * 0.008);
    const swing = 1 + chance(code, `s${i}`) * 0.014;
    const volume = Math.round((shares * (0.001 + chance(code, `v${i}`) ** 3 * 0.009)) / (company.heavy ? 0.6 : 1));
    prices.push([days[i], open, Math.max(open, close) * swing, Math.min(open, close) / swing, close, adjusted, volume]);
  }
  return { shorts, prices };
}

const BLURBS = {
  Materials: "explores for, mines and sells minerals from its projects in Australia",
  Energy: "produces and sells energy, and develops new supply",
  Banks: "takes deposits and lends to households and businesses",
  "Software & Services": "sells software that its customers pay for by subscription",
};

export async function seedMarket(db, today) {
  const calendar = marketDays(today);
  const ranked = COMPANIES.map((company, rank) => ({ company, rank, ...companyFigures(company, rank) }));

  await db.rows(
    "company-metadata",
    ["stock_code", "company_name", "sector", "industry", "market_cap", "website", "description", "exchange", "address", "tags", "enhanced_summary", "company_history", "key_people", "competitive_advantages", "risk_factors", "recent_developments", "enrichment_status", "enrichment_date", "key_metrics", "key_metrics_updated_at", "hq_state"],
    ranked.map(({ company: { code, name, industry, value }, price }) => {
      const does = BLURBS[industry] ?? `works in ${industry.toLowerCase()}`;
      const eps = chance(code, "profit") > 0.25 ? price / (8 + chance(code, "pe") * 34) : null;
      const states = ["NSW", "VIC", "WA", "QLD", "SA"];
      return [
        code, name, industry, industry, String(value), `https://${code.toLowerCase()}.example.com`,
        `${name} ${does}.`, "ASX", `1 Sample Street, ${pick(states, code, "state")}`, [industry.split(/[ ,&]+/)[0].toLowerCase(), "asx"],
        `${name} ${does}. This is sample text for the local copy of shorted: it describes no real event.`,
        `${name} joined the ASX in ${1985 + Math.floor(chance(code, "listed") * 35)}.`,
        JSON.stringify([{ name: "Alex Sample", role: "Chief Executive Officer" }, { name: "Robin Sample", role: "Chair" }]),
        "Scale in its main market.", "Prices for what it sells can fall.", "Reported its half year.",
        "completed", dayBefore(today, 20),
        JSON.stringify({
          market_cap: value, pe_ratio: eps ? round(price / eps, 2) : null, eps: eps ? round(eps, 3) : null,
          dividend_yield: chance(code, "pays") > 0.4 ? round(1 + chance(code, "yield") * 6, 2) : 0, // a percent
          beta: round(0.5 + chance(code, "beta") * 1.3, 2),
          avg_volume: Math.round((value / price) * 0.004),
          "52_week_high": round(price * 1.31, 2), "52_week_low": round(price * 0.72, 2),
        }),
        dayBefore(today, 1), pick(states, code, "state").toLowerCase(),
      ];
    }),
  );

  const shorts = [];
  const prices = [];
  for (const { company, rank } of ranked) {
    const history = stockHistory(company, rank, calendar);
    for (const [day, short, issued, pct] of history.shorts)
      shorts.push([day, `${company.listed.replace(/\.$/, "")} ORDINARY`, company.code, short, issued, pct]);
    for (const [day, ...bar] of history.prices)
      prices.push([company.code, day, ...bar.map((n, i) => (i < 5 ? round(n, 4) : n))]);
  }
  await db.rows("shorts", ["DATE", "PRODUCT", "PRODUCT_CODE", "REPORTED_SHORT_POSITIONS", "TOTAL_PRODUCT_IN_ISSUE", "PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS"], shorts);
  await db.rows("stock_prices", ["stock_code", "date", "open", "high", "low", "close", "adjusted_close", "volume"], prices);

  const indices = [["XJO", "S&P/ASX 200", 8650], ["XAO", "All Ordinaries", 8890], ["XKO", "S&P/ASX 300", 8580], ["XJT", "S&P/ASX 200 Total Return", 121400]];
  await db.rows("index_metadata", ["index_code", "name", "source_symbol"], indices.map(([code, name]) => [code, name, `^${code}`]), "ON CONFLICT DO NOTHING");
  await db.rows("index_prices", ["index_code", "date", "open", "high", "low", "close", "volume"],
    indices.flatMap(([code, , level]) => {
      const path = walk("the index", calendar.days.length, 0.006, 0.001);
      return calendar.days.map((day, i) => { const close = level * path[i]; return [code, day, close * 0.999, close * 1.005, close * 0.994, close, 6e8]; });
    }));
  await db.rows("asx_gross_short_sales", ["report_date", "stock_code", "company_name", "product_class", "gross_short_sales", "issued_capital", "gross_short_pct", "source"],
    calendar.days.slice(-30).flatMap((day) => ranked.map(({ company, issued }) => {
      const sold = Math.round(issued * chance(company.code, `g${isoDay(day)}`) * 0.0018);
      return [day, company.code, company.listed, "FPO", sold, issued, (sold / issued) * 100, "sample"];
    })));
  return { ranked, ...calendar };
}

export const round = (n, places) => Math.round(n * 10 ** places) / 10 ** places;
