// What each stock page shows besides prices: news, notices, results, dividends, directors,
// holders and the reports that are written from them.
import { chance, dayBefore, isoDay, pick } from "./random.mjs";
import { round } from "./market.mjs";

const PEOPLE = ["Alex Sample", "Robin Sample", "Kim Example", "Jo Placeholder", "Lee Specimen"];
const url = (...parts) => `https://example.com/${parts.join("/")}`.toLowerCase();

export async function seedStocks(db, today, { ranked }) {
  const back = (n) => dayBefore(today, n);
  const each = (fn) => ranked.flatMap(({ company, ...figures }) => fn({ ...company, ...figures }));

  await db.rows("asx_announcements", ["stock_code", "announcement_date", "headline", "is_price_sensitive", "announcement_type", "pdf_url", "source"],
    each(({ code }) => ["Quarterly activities report", "Change of director's interest notice", "Becoming a substantial holder", "Investor presentation", "Half year results", "Proposed issue of securities"]
      .map((headline, i) => [code, back(4 + i * 17 + Math.floor(chance(code, headline) * 9)), headline, i % 3 === 0, pick(["report", "notice"], code, i), url("asx", code, i), "asx"])));
  const RAISINGS = ["Completion of $40m institutional placement", "Share purchase plan offer booklet", "Accelerated entitlement offer opens", "Trading halt for a capital raising"];
  await db.rows("asx_announcements", ["stock_code", "announcement_date", "headline", "is_price_sensitive", "announcement_type", "pdf_url", "source"],
    each(({ code }) => chance(code, "raises") > 0.7 ? [[code, back(2 + Math.floor(chance(code, "raised") * 80)), pick(RAISINGS, code, "raising"), true, "raising", url("asx", code, "raising"), "asx"]] : []));

  await db.rows("news_articles", ["stock_code", "source", "headline", "url", "published_at", "sentiment", "relevance_score", "is_price_sensitive", "summary", "image_url"],
    each(({ code, name, heavy }) => Array.from({ length: heavy ? 8 : 3 }, (_, i) => [
      code, pick(["Sample Wire", "Example Business Daily", "Placeholder Post"], code, i),
      [`${name} shares move after its quarterly report`, `Short sellers add to ${name}`, `${name} names a new finance chief`, `What analysts say about ${name}`][i % 4],
      url("news", code, i), new Date(today.getTime() - (i * 40 + chance(code, "news", i) * 30) * 3.6e6), pick(["positive", "negative", "neutral"], code, "mood", i), 0.6 + chance(code, i) * 0.4, i === 0,
      "A sample story for the local copy of shorted. It describes no real event.", null,
    ])));

  // The squeeze radar reads a column that no migration adds: production has it, a new database does not.
  await db.query("alter table director_trades add column if not exists direction text");
  await db.rows("director_trades", ["stock_code", "director_name", "trade_type", "shares_traded", "price_per_share", "total_value", "trade_date", "announcement_url"],
    each(({ code, price }) => Array.from({ length: Math.floor(chance(code, "trades") * 7) }, (_, i) => {
      const shares = Math.round((2 + chance(code, "size", i) * 90) * 1000);
      const paid = round(price * (0.85 + chance(code, "paid", i) * 0.3), 3);
      return [code, pick(PEOPLE, code, i), chance(code, "side", i) > 0.35 ? "buy" : "sell", shares, paid, round(shares * paid, 2), back(3 + i * 41), url("asx", code, "3y", i)];
    })));

  await db.rows("dividend_history", ["stock_code", "ex_date", "payment_date", "amount_per_share", "franking_percentage", "dividend_type", "record_date", "period_end", "declared_currency", "declared_amount", "announced_on"],
    each(({ code, price }) => chance(code, "pays") > 0.4 ? Array.from({ length: 8 }, (_, i) => {
      const amount = round(price * (0.008 + chance(code, "div", i) * 0.018), 3);
      const ex = 45 + i * 182;
      return [code, back(ex), back(ex - 24), amount, 100, i % 2 ? "final" : "interim", back(ex - 1), back(ex + 60), "AUD", amount, back(ex + 20)];
    }) : []));

  const fiscalYear = today.getUTCMonth() >= 8 ? today.getUTCFullYear() : today.getUTCFullYear() - 1;
  await db.rows("stock_fundamentals", ["stock_code", "period_type", "period_end", "fiscal_year", "currency", "revenue", "net_income", "eps_basic", "eps_diluted", "operating_cash_flow", "free_cash_flow", "shares_outstanding", "source", "source_fetched_at", "gross_profit", "operating_income", "ebitda", "ebit", "interest_expense", "pretax_income", "tax_provision", "capital_expenditure", "total_assets", "total_liabilities", "total_equity", "cash_and_equivalents", "total_debt", "net_debt", "current_assets", "current_liabilities"],
    each(({ code, value, issued }) => {
      const profitable = chance(code, "profit") > 0.25;
      const base = value * (0.15 + chance(code, "sales") * 0.6);
      return Array.from({ length: 5 }, (_, i) => {
        const revenue = base * (1 - i * (0.04 + chance(code, "growth") * 0.09)) * (0.95 + chance(code, "wobble", i) * 0.1);
        const profit = revenue * (profitable ? 0.05 + chance(code, "margin") * 0.18 : -0.06 - chance(code, "margin") * 0.3) * (0.85 + chance(code, "profit", i) * 0.3);
        const assets = value * 0.8;
        return [code, "annual", `${fiscalYear - i}-06-30`, fiscalYear - i, "AUD", revenue, profit, profit / issued, profit / issued, profit * 1.35, profit * 0.7, issued, "yahoo", back(9),
          revenue * 0.42, profit * 1.5, profit * 1.9, profit * 1.5, revenue * 0.01, profit * 1.4, Math.max(0, profit * 0.4), revenue * 0.06, assets, assets * 0.45, assets * 0.55, assets * 0.08, assets * 0.2, assets * 0.12, assets * 0.25, assets * 0.16].map((n) => (typeof n === "number" ? round(n, Math.abs(n) < 1_000 ? 4 : 0) : n)); // money with cents reads as converted from another currency
      });
    }));

  const small = each((stock) => (stock.value < 3e9 && ["Materials", "Energy", "Pharmaceuticals, Biotechnology & Life Sciences", "Software & Services"].includes(stock.industry) ? [stock] : []));
  await db.rows("appendix_cash_runway", ["stock_code", "form_type", "quarter_end_date", "announcement_date", "announcement_headline", "source_url", "net_operating_cash_flow_aud", "cash_and_equivalents_aud", "unused_financing_aud", "total_available_funding_aud", "estimated_quarters_funding", "is_cash_flow_positive", "currency", "unit_multiplier", "extraction_method"],
    small.map(({ code, value }) => {
      const cash = value * (0.02 + chance(code, "cash") * 0.1);
      const burn = -cash / (1.5 + chance(code, "burn") * 12);
      return [code, "appendix_5b", back(88), back(58), "Quarterly cash flow report", url("asx", code, "5b"), burn, cash, 0, cash, round(cash / -burn, 1), false, "AUD", 1000, "text"];
    }));

  const holders = [["sample-super", "Sample Super", "super_fund"], ["example-index", "Example Index Funds", "index_manager"], ["placeholder-capital", "Placeholder Capital", "active_manager"], ["specimen-partners", "Specimen Partners", "hedge_fund"], ["demo-securities", "Demo Securities", "bank_broker"]];
  await db.rows("ownership_institutions", ["slug", "name", "kind", "country", "aum_aud", "aum_as_at", "aum_source", "description"],
    holders.map(([slug, name, kind], i) => [slug, name, kind, "AU", (5 - i) * 4e10, back(90), "sample", `${name} is made up for the local copy of shorted.`]));
  await db.rows("substantial_holder_notices", ["announcement_url", "stock_code", "form", "holder_name", "holder_key", "institution_slug", "event_date", "announced_on", "previous_pct", "present_pct", "previous_votes", "present_votes", "ceased", "parser_version", "read_by"],
    each(({ code, issued }) => holders.filter(([slug]) => chance(code, slug) > 0.55).flatMap(([slug, name]) => {
      const pct = 5 + chance(code, slug, "pct") * 5;
      return [0, 1, 2].map((i) => {
        const now = round(pct + i * (chance(code, slug, "way") - 0.4) * 1.1, 2);
        const was = i === 2 ? 0 : round(pct + (i + 1) * (chance(code, slug, "way") - 0.4) * 1.1, 2);
        const on = 12 + i * 95 + Math.floor(chance(code, slug, i) * 30);
        return [url("asx", code, slug, i), code, i === 2 ? "603" : "604", name, slug, slug, back(on + 2), back(on), was, now, Math.round(issued * was / 100), Math.round(issued * now / 100), false, 6, "parser"];
      });
    })));
  await db.rows("ownership_funds", ["fund_key", "name", "fund_type", "asx_code", "manager_name", "institution_slug", "category", "aum_aud", "aum_as_at", "source"],
    [["asx:SMPL", "Example ASX 200 ETF", "etf", "SMPL", "Example Index Funds", "example-index", "Australian shares", 9e9, back(40), "sample"], ["super:sample-super", "Sample Super Balanced", "super_fund", null, "Sample Super", "sample-super", "Balanced", 8e10, back(180), "sample"]]);
  const snapshots = await db.rows("fund_holding_snapshots", ["institution_slug", "fund_name", "fund_code", "source_kind", "source_url", "as_at", "holdings_total", "holdings_matched", "value_total_aud"],
    [["example-index", "Example ASX 200 ETF", "SMPL", "etf", url("fund", "smpl"), back(6), 100, 100, 9e9], ["sample-super", "Sample Super Balanced", null, "super_phd", url("fund", "super"), back(180), 100, 100, 2e10]], "returning id, value_total_aud");
  const biggest = each((s) => [s]).sort((a, b) => b.value - a.value).slice(0, 100);
  const total = biggest.reduce((sum, s) => sum + s.value, 0);
  await db.rows("fund_holdings", ["snapshot_id", "stock_code", "security_name", "units", "value_aud", "weight_pct", "match_method"],
    snapshots.flatMap(({ id, value_total_aud }) => biggest.map((s) => { const held = value_total_aud * s.value / total; return [id, s.code, s.listed, Math.round(held / s.price), Math.round(held), round(100 * s.value / total, 4), "ticker"]; })));

  await db.rows("market_moves", ["move_key", "kind", "stock_code", "related_codes", "direction", "change_pct", "price", "volume_ratio", "headline", "summary", "sources", "tags", "significance", "observed_at", "market_date", "content_hash", "actor"],
    ranked.filter((_, i) => i % 9 === 0).map(({ company: { code, name }, price }, i) => {
      const up = chance(code, "move") > 0.5;
      return [`local:${code.toLowerCase()}`, "stock", code, [], up ? "up" : "down", round((up ? 1 : -1) * (3 + chance(code, "by") * 9), 2), round(price, 2), 2.4, `${name} ${up ? "climbs" : "falls"} on heavy volume`, `${name} moved more than usual today. This is a sample note for the local copy of shorted.`, "[]", ["sample"], 1 + (i % 5), new Date(today.getTime() - i * 5.1e7), isoDay(back(1 + i)), `local-${code}`, "local-stack"];
    }));

  // The night's price sweep, which the strategy job waits for.
  await db.rows("sync_status", ["run_id", "started_at", "completed_at", "status", "checkpoint_stocks_total", "checkpoint_stocks_processed", "checkpoint_stocks_successful"],
    [["00000000-0000-4000-8000-000000000001", new Date(today.getTime() - 7.2e6), new Date(today.getTime() - 3.6e6), "completed", ranked.length, ranked.length, ranked.length]]);
  await seedReports(db, today, ranked);
}

/** Eight weeks of written reports, worked out from the figures in the database. */
async function seedReports(db, today, ranked) {
  const stock = new Map(ranked.map(({ company }) => [company.code, company]));
  const { rows: dates } = await db.query(`select distinct "DATE"::date::text as day from shorts where "DATE" > $1 order by 1 desc`, [isoDay(dayBefore(today, 160))]);
  const weeks = dates.map(({ day }) => day).filter((_, i) => i % 5 === 0);
  const { rows } = await db.query(
    `select "DATE"::date::text as day, "PRODUCT_CODE" as code, "PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" as pct from shorts where "DATE"::date = any($1::date[])`, [weeks]);
  const { rows: volumes } = await db.query(
    `select s."PRODUCT_CODE" as code, s."REPORTED_SHORT_POSITIONS" / v.average as days from shorts s join lateral (select avg(volume) as average from (select volume from stock_prices where stock_code = s."PRODUCT_CODE" and volume > 0 order by date desc limit 20) p) v on v.average > 0 where s."DATE"::date = $1`, [weeks[0]]);
  const cover = new Map(volumes.map(({ code, days }) => [code, Number(days)]));
  const at = new Map(weeks.map((day) => [day, new Map()]));
  for (const { day, code, pct } of rows) at.get(day).set(code, pct);
  const mean = (list) => list.reduce((sum, n) => sum + n, 0) / list.length;

  const reports = weeks.slice(0, 8).flatMap((day, week) => {
    const before = weeks[week + 1];
    if (!before) return [];
    const now = [...at.get(day)].filter(([code]) => at.get(before).has(code)).sort(([, a], [, b]) => b - a);
    const was = at.get(before);
    const topTen = new Set([...was].sort(([, a], [, b]) => b - a).slice(0, 10).map(([code]) => code));
    const history = (code) => weeks.slice(week, week + 13).reverse().flatMap((on) => at.get(on).get(code) ?? []);
    const base = (code) => ({ code, name: stock.get(code).name, industry: stock.get(code).industry, days_to_cover: cover.has(code) ? round(cover.get(code), 1) : null, history: history(code) });
    const change = ([code, pct]) => pct - was.get(code);
    const mover = ([code, pct]) => ({ ...base(code), current_pct: pct, previous_pct: was.get(code), change: pct - was.get(code), z_score: 1.8, streak_weeks: 2, significance: 0.8 });
    const moved = [...now].sort((a, b) => change(b) - change(a));
    const groups = Map.groupBy(now, ([code]) => stock.get(code).industry);
    const [topCode, topPct] = now[0];
    return [[
      isoWeek(day), day, before, `${stock.get(topCode).name} leads as short sellers hold their ground`,
      `${topCode} is the most shorted stock on the ASX, at ${topPct.toFixed(2)}% of its shares. This report is a sample.`,
      JSON.stringify({ opening_hook: "A quiet week for short sellers. This text is a sample.", top_analysis: `${topCode} stays on top.`, movers_analysis: `${moved[0][0]} rose the most.`, industry_analysis: "Miners carry the largest positions.", outlook: "The next report is due in four trading days." }),
      JSON.stringify(now.slice(0, 10).map(([code, pct], i) => ({ ...base(code), rank: i + 1, short_pct: pct, wow_change: pct - was.get(code), is_new_entrant: i < 10 && !topTen.has(code) }))),
      JSON.stringify(moved.slice(0, 10).map(mover)), JSON.stringify(moved.slice(-10).reverse().map(mover)),
      JSON.stringify([...groups].map(([industry, list]) => ({ industry, avg_short_pct: mean(list.map(([, pct]) => pct)), wow_change: mean(list.map(change)), stock_count: list.length, top_stock_code: list[0][0], top_stock_pct: list[0][1] })).sort((a, b) => b.avg_short_pct - a.avg_short_pct)),
      JSON.stringify({ total_stocks_shorted: now.length, avg_short_pct: mean(now.map(([, pct]) => pct)), max_short_pct: topPct, max_short_code: topCode, wow_avg_change: mean(now.map(change)), median_short_pct: now[now.length >> 1][1], stocks_above_10pct: now.filter(([, pct]) => pct >= 10).length, stocks_above_5pct: now.filter(([, pct]) => pct >= 5).length, riser_count: now.filter((r) => change(r) > 0.01).length, faller_count: now.filter((r) => change(r) < -0.01).length }),
      JSON.stringify([{ question: "What is short interest?", answer: "The share of a company's stock that has been sold short." }]), 0.9, "sample", `${day}T06:00:00Z`,
    ]];
  });
  const year = today.getUTCFullYear() - 1;
  const lastYear = reports.slice(0, 1).map(([, , , , , ...rest]) => [String(year), `${year}-12-31`, `${year - 1}-12-31`, `${year} in short selling: a sample`, "A sample of the year in review.", ...rest]);
  await db.rows("weekly_reports", ["week_slug", "report_date", "previous_date", "headline", "summary", "narrative", "top_shorted", "risers", "fallers", "industry_breakdown", "market_stats", "faqs", "quality_score", "llm_model", "published_at"], [...reports, ...lastYear], "ON CONFLICT DO NOTHING");
  await db.rows("editorial_takes", ["slug", "headline", "stock_code", "body_md", "sentiment", "source_name", "word_count", "model", "published_at", "tier", "body_format", "standfirst", "byline"],
    ranked.slice(0, 9).map(({ company: { code, name } }, i) => [`sample-take-on-${code.toLowerCase()}`, `What the shorts see in ${name}`, code, `## The position\n\nShort sellers hold a large position in ${name}. This article is a sample.\n\n## What to watch\n\nThe next ASIC report.`, "neutral", "Sample Wire", 40, "sample", dayBefore(today, i * 3 + 1), "take", "markdown", "A sample article for the local copy of shorted.", "Shorted"]));
}

function isoWeek(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const week = Math.ceil(((date - Date.UTC(date.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
