#!/usr/bin/env node
/**
 * Runs all of shorted on this machine, with nothing from production: the site as it is built
 * for release, the real API and price service on a real Postgres, Redis, a Firestore emulator,
 * the edge worker, and a stand-in for Flaggr. The figures and the people are made up.
 *
 *   node web/scripts/local/stack.mjs up          start it, and return when it answers
 *   node web/scripts/local/stack.mjs help        everything else
 *
 * Guide: docs/local-stack.md
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, openSync, readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DATA, databaseName, prepareData, resetMembers } from "./data.mjs";
import { clearEdge, currentLook, openDoors, setBuilding, setLook } from "./gateway.mjs";
import { GATEWAY, SITE } from "./ports.mjs";
import { LOGS, STATE, WEB, buildServices, buildSite, envFiles, postgresUrl, removeContainers, startFirestore, startPostgres, startRedis, startServices, startSite, stop, until } from "./services.mjs";
import { database } from "./seed/database.mjs";

const HELP = `
  up       start everything and return when it answers
             --data ${Object.keys(DATA).join("|")}
             --look member|everyone|off   who gets the redesign (web-ui-uplift)
             --dev       next dev, for work on a page: quick to start, not what visitors get
             --rebuild   build the site again though nothing changed
  set      change it while it runs: --data, --look, and what goes wrong on the way
             --slow 3000        every API answer waits this long
             --slow-pages 3000  every page waits this long
             --fail GetStock    API calls with this in their address answer 503
             --empty GetStock   and these answer {}
             --clear            nothing goes wrong
  status   what is running, and how it is set
  check    open every page without a browser, and say what is missing or broken
  test     the browser tests (needs Playwright's Chromium)
  down     stop it

  Sign in:  ${SITE}/__local/sign-in?as=member   (or free)
  Data:
${Object.entries(DATA).map(([name, what]) => `    ${name.padEnd(8)}${what}`).join("\n")}
`;

const PID = path.join(STATE, "stack.json");
const { values: options, positionals: [command = "help", ...rest] } = parseArgs({
  allowPositionals: true, strict: false,
  options: {
    data: { type: "string" }, look: { type: "string" }, dev: { type: "boolean" }, rebuild: { type: "boolean" },
    slow: { type: "string" }, "slow-pages": { type: "string" }, fail: { type: "string", multiple: true }, empty: { type: "string", multiple: true }, clear: { type: "boolean" },
  },
});
const say = (line) => console.log(line);

async function secretOf() {
  const file = path.join(STATE, "secret");
  // Kept with the build, which was made with it. It opens nothing but this machine's own copy.
  if (!existsSync(file)) await writeFile(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  return readFileSync(file, "utf8");
}
const ask = async (body, where = "/__local/state") => {
  const response = await fetch(GATEWAY + where, body && { method: "POST", body: JSON.stringify(body) });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.message);
  return answer;
};
/** The figures a command prints are only worth something once the site is up. */
const whenReady = () => {
  if (alive() && JSON.parse(readFileSync(PID, "utf8")).state === "starting") throw new Error("Still starting: try again when `up` says Ready.");
};
const alive = () => { try { const { pid } = JSON.parse(readFileSync(PID, "utf8")); process.kill(pid, 0); return pid; } catch { return null; } };

// ---------------------------------------------------------------- The keeper: holds it all up

async function serve() {
  const began = Date.now();
  await mkdir(LOGS, { recursive: true });
  const secret = await secretOf();
  const development = Boolean(options.dev);
  let data = options.data ?? "usual";
  let closing;
  const close = () => (closing ??= (async () => {
    for (const name of ["build", "go-build", "go-build-strategies", "strategies-daily", "strategies-backtest", "site", "api", "market-data", "firestore", "redis", "postgres"]) await stop(name, name === "postgres" ? "SIGINT" : "SIGTERM");
    removeContainers();
    await rm(PID, { force: true });
  })());
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void close().finally(() => process.exit(0)));
  const note = (state, more) => writeFile(PID, JSON.stringify({ pid: process.pid, state, ...more }));
  try {
    await note("starting");
    setLook(options.look ?? "member");
    const found = await envFiles();
    if (found.length) throw new Error(`web/${found[0]} would be read by the site, and may hold real addresses or keys. Move it away first.`);
    say("Starting the databases.");
    await Promise.all([startPostgres(), startRedis(), startFirestore()]);
    await until("Postgres", async () => { const db = database(postgresUrl("postgres")); try { await db.query("select 1"); } finally { await db.end(); } });
    const onData = async (next) => {
      // First, because Postgres copies no database that is in use.
      await Promise.all(["site", "api", "market-data", "redis"].map((name) => stop(name)));
      await prepareData(next, { say });
      await resetMembers(next);
      data = next;
      await startRedis();
      await clearEdge();
      await startServices(databaseName(data), secret);
      await startSite(secret, { development });
    };
    setBuilding(true);
    await openDoors({ secret, onData, onReset: () => resetMembers(data), info: () => ({ site: SITE, api: GATEWAY, data, development, logs: LOGS }) });
    // Side by side: the site's build is the long one, and needs none of the rest.
    const built = development ? null : buildSite(secret, { rebuild: options.rebuild, say });
    built?.catch(() => undefined);
    say("Building the API, the price service and the strategy engine.");
    await buildServices();
    await prepareData(data, { say });
    await resetMembers(data);
    await startServices(databaseName(data), secret);
    await built;
    setBuilding(false);
    await startSite(secret, { development });
    await note("ready");
    say(`Ready in ${Math.round((Date.now() - began) / 1000)} s: ${SITE}, data "${data}", redesign for ${currentLook()}.`);
  } catch (error) {
    say(`Failed: ${error.message}`);
    await note("failed", { error: error.message });
    await close();
    process.exit(1);
  }
}

// ---------------------------------------------------------------- The commands

const commands = {
  help: () => say(HELP),
  serve,
  async up() {
    if (alive()) { await commands.set(); return; }
    await mkdir(LOGS, { recursive: true });
    await rm(LOGS, { recursive: true, force: true });
    await mkdir(LOGS, { recursive: true });
    const log = path.join(LOGS, "stack.log");
    const out = openSync(log, "a");
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "serve", ...process.argv.slice(3)], { cwd: WEB, detached: true, stdio: ["ignore", out, out] });
    let shown = 0;
    let gone = false;
    child.once("exit", () => { gone = true; });
    while (true) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const text = readFileSync(log, "utf8");
      process.stdout.write(text.slice(shown));
      shown = text.length;
      if (/^Ready in /m.test(text)) break;
      if (gone) process.exit(1);
    }
    child.unref();
    process.exit(0);
  },
  async set() {
    whenReady();
    const wrong = [];
    if (options.slow) wrong.push({ where: "api", delayMs: Number(options.slow) });
    if (options["slow-pages"]) wrong.push({ where: "page", delayMs: Number(options["slow-pages"]) });
    for (const match of options.fail ?? []) wrong.unshift({ where: "api", match, status: 503 });
    for (const match of options.empty ?? []) wrong.unshift({ where: "api", match, answer: "empty" });
    say(JSON.stringify(await ask({
      ...(options.look && { look: options.look }), ...(options.data && { data: options.data }),
      ...((wrong.length > 0 || options.clear) && { conditions: wrong }),
    }), null, 2));
  },
  async status() {
    if (!alive()) return say("Not running.");
    const { state } = JSON.parse(readFileSync(PID, "utf8"));
    say(state === "ready" ? JSON.stringify(await ask(), null, 2) : `${state}. See ${LOGS}/stack.log`);
  },
  async check() { whenReady(); const { check } = await import("./check.mjs"); process.exitCode = (await check(rest)) ? 0 : 1; },
  async test() {
    whenReady();
    const run = async (name, ...args) => {
      say(`\n${name}`);
      const child = spawn(process.execPath, [path.join(WEB, "scripts/playwright.mjs"), "test", "-c", "playwright.local.config.ts", ...args], { cwd: WEB, stdio: "inherit", env: { ...process.env, SHORTED_LOCAL_RUN: name.replace(/\W+/g, "-").toLowerCase() } });
      return new Promise((resolve) => child.once("exit", (code) => resolve(code ?? 1)));
    };
    const { data } = await ask();
    // With Playwright's own arguments: one plain run, on whatever the stack is set to.
    if (process.argv.length > 3) { process.exitCode = await run("Your tests", ...process.argv.slice(3)); return; }
    const codes = [
      await run("Side by side", "--grep-invert", "@alone"),
      await run("One at a time", "--grep", "@alone", "--workers=1"),
    ];
    await ask({ data: "late" });
    codes.push(await run("With a late ASIC report", "--grep", "@late"));
    await ask({ data });
    process.exitCode = Math.max(...codes);
  },
  async down() {
    const pid = alive();
    if (!pid) return say("Not running.");
    process.kill(pid, "SIGTERM");
    while (alive()) await new Promise((resolve) => setTimeout(resolve, 200));
    say("Stopped.");
  },
};
const run = commands[command];
if (!run) { say(HELP); process.exit(1); }
try { await run(); } catch (error) { console.error(error.cause?.code === "ECONNREFUSED" ? "Not running: start it with `up`." : error.message); process.exit(1); }
