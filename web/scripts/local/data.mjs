// The databases of the local stack, one for each state of the data a page has to live with.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FIRESTORE, postgresUrl, runStrategies } from "./services.mjs";
import { database } from "./seed/database.mjs";
import { seedMarket } from "./seed/market.mjs";
import { seedStocks } from "./seed/stocks.mjs";
import { resetPeople } from "./seed/people.mjs";
import { seedPlaces } from "./seed/places.mjs";
import { dayBefore, isoDay } from "./seed/random.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = path.resolve(HERE, "../../../services/migrations");

export const DATA = {
  usual: "Everything, with ASIC's last report four trading days old, as on most days.",
  late: "ASIC's last report is ten days old, as over Christmas.",
  thin: "Few reports, and many stocks with no name, price or history.",
  empty: "Every table there and none with a row in it, as on a new machine.",
};

// Production's table came from an import, so some columns are not as 000001 makes them. 000083
// and the API's own reads need them as production has them.
const AS_PRODUCTION = `
  ALTER TABLE "company-metadata" ADD COLUMN IF NOT EXISTS address text, ADD COLUMN IF NOT EXISTS summary text,
    ADD COLUMN IF NOT EXISTS details text, ADD COLUMN IF NOT EXISTS financial_statements jsonb;
  ALTER TABLE "company-metadata" ALTER COLUMN market_cap TYPE text USING market_cap::text;`;

async function migrate(db, say) {
  const { rows } = await db.query("select 1 from pg_available_extensions where name = 'vector'");
  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith(".up.sql")).sort()) {
    // The API runs without the embeddings table, and few machines have pgvector.
    if (rows.length === 0 && file.startsWith("000044_")) continue;
    try { await db.query(readFileSync(path.join(MIGRATIONS, file), "utf8")); } catch (error) {
      await db.query("rollback").catch(() => undefined);
      throw new Error(`Migration ${file}: ${error.message}`);
    }
    if (file.startsWith("000001_")) await db.query(AS_PRODUCTION);
    await db.query("reset all");
  }
  say("Tables made from services/migrations.");
}

async function refresh(db) {
  await db.query("set client_min_messages = warning");
  const { rows } = await db.query("select matviewname from pg_matviews where schemaname = 'public'");
  // Some read others: a second round gives those the first round's rows.
  for (let round = 0; round < 2; round++) for (const { matviewname } of rows) await db.query(`refresh materialized view "${matviewname}"`);
  await db.query("analyze");
}

const CHANGES = {
  async late(db, today) {
    await db.query('delete from shorts where "DATE" > $1', [isoDay(dayBefore(today, 10))]);
  },
  async thin(db, today) {
    await db.query(`delete from shorts where "DATE" < $1 or (hashtext("PRODUCT_CODE") % 3 = 0 and "DATE" < $2)`, [isoDay(dayBefore(today, 24)), isoDay(dayBefore(today, 7))]);
    await db.query(`delete from "company-metadata" where hashtext(stock_code) % 4 = 0`);
    await db.query(`update "company-metadata" set industry = null, key_metrics = null, description = null, enhanced_summary = null where hashtext(stock_code) % 4 = 1`);
    await db.query("delete from stock_prices where hashtext(stock_code) % 3 = 1 or date < $1", [isoDay(dayBefore(today, 24))]);
  },
};

/** What the figures were made from. Another day, seed or migration makes them again. */
function madeFrom(today) {
  const id = createHash("sha256").update(isoDay(today));
  const files = [fileURLToPath(import.meta.url), ...readdirSync(path.join(HERE, "seed")).sort().map((f) => path.join(HERE, "seed", f)),
    ...readdirSync(MIGRATIONS).filter((f) => f.endsWith(".up.sql")).sort().map((f) => path.join(MIGRATIONS, f))];
  for (const file of files) id.update(readFileSync(file));
  return id.digest("hex").slice(0, 16);
}

export const databaseName = (profile) => `shorted_${profile}`;

/** Makes the database of `profile` when it is not there yet, and returns its name. */
export async function prepareData(profile, { say = () => {}, fresh = false } = {}) {
  if (!Object.hasOwn(DATA, profile)) throw new Error(`--data is one of ${Object.keys(DATA).join(", ")}`);
  const today = new Date();
  const wanted = madeFrom(today);
  const admin = database(postgresUrl("postgres"));
  const note = async (name) => (await admin.query("select shobj_description(oid, 'pg_database') as note from pg_database where datname = $1", [name])).rows[0]?.note;
  const make = async (name, from, fill) => {
    if (!fresh && (await note(name)) === wanted) return;
    await admin.query(`drop database if exists ${name} with (force)`);
    await admin.query(`create database ${name}${from ? ` template ${from}` : ""}`);
    const db = database(postgresUrl(name));
    try { await fill(db); } finally { await db.end(); }
    // Last, so a run that was cut short is not taken for a finished one.
    await admin.query(`comment on database ${name} is '${wanted}'`);
  };
  try {
    await make("shorted_empty", null, (db) => migrate(db, say));
    if (profile !== "empty") {
      await make("shorted_usual", "shorted_empty", async (db) => {
        say("Filling it with five years of made-up figures.");
        await db.begin();
        await seedAll(db, today);
        await db.commit();
        await refresh(db);
        say("Running the strategies over them.");
        await runStrategies("shorted_usual");
      });
    }
    if (CHANGES[profile]) await make(databaseName(profile), "shorted_usual", async (db) => { await CHANGES[profile](db, today); await refresh(db); });
  } finally { await admin.end(); }
  return databaseName(profile);
}

async function seedAll(db, today) {
  const market = await seedMarket(db, today);
  await seedStocks(db, today, market);
  await seedPlaces(db, today);
}

/** Puts back what the members keep, as it was before a test or a click changed it. */
export async function resetMembers(profile) {
  const db = database(postgresUrl(databaseName(profile)));
  try { await resetPeople(db, FIRESTORE); } finally { await db.end(); }
}
