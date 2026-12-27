// What the made-up members keep: a portfolio and favourites in Firestore, a plan, alerts and
// saved strategies in Postgres, and a few posts. Put back whole by reset(), so a test may change it.
import { MEMBERS } from "../members.mjs";
import { dayBefore, isoDay } from "./random.mjs";

const HOLDINGS = [["BHP", 420, 39.2], ["PLS", 5200, 2.86], ["CBA", 60, 118.5], ["ZIP", 3000, 1.94], ["WA1", 150, 14.1], ["LTR", 9000, 0.82]];
const FAVOURITES = ["PDN", "BOE", "PLS", "FLT", "CSL", "IEL", "SYR"];

const typed = (value) => {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(typed) } };
  if (typeof value === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typed(v)])) } };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  return typeof value === "boolean" ? { booleanValue: value } : { stringValue: value };
};

/** `firestore`: { host, project }. Writes and wipes as an owner, which only an emulator allows. */
export async function resetPeople(db, firestore, today = new Date()) {
  const { member } = MEMBERS;
  const documents = `v1/projects/${firestore.project}/databases/(default)/documents`;
  const ask = async (method, path, body) => {
    const response = await fetch(`http://${firestore.host}/${path}`, { method, headers: { authorization: "Bearer owner", "content-type": "application/json" }, body: body && JSON.stringify(body) });
    if (!response.ok) throw new Error(`Firestore answered ${response.status} to ${method} ${path}: ${await response.text()}`);
  };
  const put = (path, data) => ask("PATCH", `${documents}/${path}`, { fields: typed(data).mapValue.fields });

  await ask("DELETE", `emulator/${documents}`);
  await Promise.all([
    put(`portfolios/${member.id}`, { holdings: HOLDINGS.map(([symbol, shares, averagePrice]) => ({ symbol, shares, averagePrice })), updatedAt: today }),
    put(`watchlists/${member.id}`, { items: FAVOURITES.map((symbol, i) => ({ symbol, addedAt: dayBefore(today, i + 2) })), updatedAt: today }),
    ...[["PLS", "How long can the shorts stay in lithium?", 14], ["PLS", "What the last quarterly said", 3], ["BHP", "Copper growth from here", 6]].map(([stockCode, title, score], i) => {
      const createdAt = new Date(today.getTime() - (i + 1) * 9e7);
      return put(`stock_communities/${stockCode}/threads/local-${i}`, { stockCode, type: "question", title, body: "A sample post for the local copy of shorted.", score, commentCount: 0, sourceCount: 0, highSignal: false, status: "active", author: { userId: "local-author", displayName: "Pat Poster", handle: "patposter" }, sources: [], createdAt, updatedAt: createdAt, lastActivityAt: createdAt });
    }),
  ]);

  await db.begin();
  for (const table of ["alert_events", "alert_monitors", "api_subscriptions", "api_tokens", "user_saved_strategies", "portfolio_digest_subscriptions", "chat_conversations"]) await db.query(`delete from ${table} where user_id like 'local-%'`);
  await db.rows("api_subscriptions", ["user_id", "user_email", "stripe_customer_id", "stripe_subscription_id", "status", "tier", "current_period_start", "current_period_end"],
    [[member.id, member.email, "cus_local", "sub_local", "active", "premium", dayBefore(today, 12), dayBefore(today, -18)]]);
  const monitors = [["short", "stock", "PLS", "short_interest_above", 15, "daily", "active"], ["rise", "stock", "BOE", "short_interest_rises", 1, "daily", "active"], ["director", "stock", "BHP", "director_trade", null, "daily", "active"], ["industry", "industry", "Materials", "new_top_ten_entry", null, "weekly", "paused"]];
  await db.rows("alert_monitors", ["id", "user_id", "user_email", "scope", "target", "condition", "threshold", "cadence", "status", "created_at"],
    monitors.map(([id, scope, target, condition, threshold, cadence, status], i) => [`local-${id}`, member.id, member.email, scope, target, condition, threshold, cadence, status, dayBefore(today, 30 - i)]));
  await db.rows("alert_events", ["monitor_id", "user_id", "scope", "target", "condition", "threshold", "cadence", "report_date", "compared_to_date", "latest_percent", "previous_percent", "payload", "email_status", "sent_at"],
    [["local-short", "PLS", "short_interest_above", 15, 6, 16.1, 14.8], ["local-rise", "BOE", "short_interest_rises", 1, 9, 13.2, 11.9]].map(([id, target, condition, threshold, ago, latest, previous]) => [id, member.id, "stock", target, condition, threshold, "daily", isoDay(dayBefore(today, ago)), isoDay(dayBefore(today, ago + 1)), latest, previous, "{}", "sent", dayBefore(today, ago - 1)]));
  await db.rows("user_saved_strategies", ["user_id", "strategy_ref"], [[member.id, "canslim"], [member.id, "crowded-short-breakout"]]);
  await db.commit();
}
