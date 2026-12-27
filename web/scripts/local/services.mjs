// Starts and stops the programs the stack is made of. Each uses what the machine has: its own
// Postgres and Redis, or Docker when it has neither.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { createWriteStream, existsSync, readFileSync, readdirSync } from "node:fs";
import { chmod, cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dropRefreshingPages } from "../../../scripts/drop-refreshing-pages.mjs";
import { GATEWAY, PORTS, SHIFT, SITE } from "./ports.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const WEB = path.resolve(HERE, "../..");
const REPO = path.resolve(WEB, "..");
const SERVICES = path.join(REPO, "services");
export const STATE = process.env.SHORTED_LOCAL_STATE ?? path.join(WEB, ".local");
export const LOGS = path.join(STATE, "logs");
const COMMUNITY = path.join(HERE, "../community-integration");

/** Nothing of the machine's own settings reaches a child: no cloud key, no database address. */
export const cleanEnv = (extra = {}) => ({
  ...Object.fromEntries(["PATH", "HOME", "USER", "SHORTED_LEAN_BUILD", "TMPDIR", "LANG", "LC_ALL", "LD_LIBRARY_PATH"].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
  ...extra,
});

const running = new Map();
export function start(name, command, args, { env = cleanEnv(), cwd = WEB } = {}) {
  const log = createWriteStream(path.join(LOGS, `${name}.log`), { flags: "a" });
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.once("exit", () => { if (running.get(name) === child) running.delete(name); });
  child.once("error", (error) => log.write(`${error.message}\n`));
  running.set(name, child);
  return child;
}
export async function stop(name, signal = "SIGTERM") {
  const child = running.get(name);
  if (!child) return;
  running.delete(name);
  const gone = new Promise((resolve) => child.once("exit", resolve));
  try { process.kill(-child.pid, signal); } catch { return; }
  await Promise.race([gone, new Promise((resolve) => setTimeout(resolve, 5000))]);
  try { process.kill(-child.pid, "SIGKILL"); } catch { /* it has gone */ }
}

/** Runs one step to its end. */
async function finish(name, command, args, options) {
  const child = start(name, command, args, options);
  const code = await new Promise((resolve) => { child.once("exit", resolve); child.once("error", () => resolve(1)); });
  if (code !== 0) throw new Error(`${name} failed. The end of ${LOGS}/${name}.log:\n${readFileSync(path.join(LOGS, `${name}.log`), "utf8").slice(-3000)}`);
}

export async function until(what, ask, seconds = 45, child) {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    if (child && child.exitCode !== null) break;
    try { return await ask(); } catch (error) { last = error; }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${what} did not start: ${last?.message ?? "it stopped"}. See ${LOGS}`);
}
const answers = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(2000) }); if (r.status >= 500) throw new Error(`${r.status}`); };

const has = (command) => spawnSync("sh", ["-c", `command -v ${command}`]).status === 0;
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const containers = [];
async function container(name, image, port, inside, ...args) {
  const id = `shorted-local-${name}-${PORTS.site}`;
  spawnSync("docker", ["rm", "--force", "--volumes", id]);
  docker("run", "--detach", "--rm", "--name", id, "--publish", `127.0.0.1:${port}:${inside}`, ...args, ...[].concat(image));
  containers.push(id);
}
export function removeContainers() { for (const id of containers.splice(0)) spawnSync("docker", ["rm", "--force", "--volumes", id]); }

// ---------------------------------------------------------------- Postgres

const PG_USER = "admin";
export const postgresUrl = (name) => `postgresql://${PG_USER}@127.0.0.1:${PORTS.postgres}/${name}?sslmode=disable`;

function postgresBinaries() {
  const roots = ["/usr/lib/postgresql", "/opt/homebrew/opt", "/usr/local/opt"].filter(existsSync)
    .flatMap((root) => readdirSync(root).filter((d) => /^\d+$|^postgresql@/.test(d)).map((d) => path.join(root, d, "bin")));
  return [...roots.sort().reverse(), ...(has("initdb") ? [""] : [])].find((dir) => dir === "" || existsSync(path.join(dir, "initdb")));
}

export async function startPostgres() {
  const bin = postgresBinaries();
  if (bin === undefined) {
    await container("postgres", ["postgres:16-alpine", "postgres", "-c", "fsync=off", "-c", "max_wal_size=4GB"], PORTS.postgres, 5432,
      "--memory", "2g", "--shm-size", "256m", "--env", `POSTGRES_USER=${PG_USER}`, "--env", "POSTGRES_HOST_AUTH_METHOD=trust");
    return;
  }
  // Postgres refuses to run as root, which is who a cloud session is.
  const asRoot = process.getuid?.() === 0;
  const data = path.join(asRoot ? `/var/tmp/shorted-local${SHIFT || ""}` : STATE, "postgres");
  const run = (command, args) => {
    const file = bin ? path.join(bin, command) : command;
    return asRoot ? ["runuser", ["-u", "postgres", "--", file, ...args]] : [file, args];
  };
  if (!existsSync(path.join(data, "PG_VERSION"))) {
    await mkdir(data, { recursive: true });
    await chmod(data, 0o700);
    if (asRoot) execFileSync("chown", ["-R", "postgres", path.dirname(data)]);
    const [command, args] = run("initdb", ["-D", data, "-A", "trust", "-U", PG_USER, "--encoding=UTF8", "--locale=C.UTF-8"]);
    execFileSync(command, args, { stdio: "ignore", cwd: "/" });
  }
  await rm(path.join(data, "postmaster.pid"), { force: true });
  const [command, args] = run("postgres", ["-D", data, "-p", String(PORTS.postgres), "-c", "listen_addresses=127.0.0.1", "-c", "unix_socket_directories=", "-c", "fsync=off", "-c", "max_wal_size=4GB"]);
  start("postgres", command, args, { cwd: "/" });
}

// ---------------------------------------------------------------- Redis, Firestore

export async function startRedis() {
  const args = ["--port", String(PORTS.redis), "--save", "", "--appendonly", "no"];
  if (has("redis-server")) start("redis", "redis-server", [...args, "--bind", "127.0.0.1"], { cwd: "/" });
  else await container("redis", ["redis:7-alpine", "redis-server", "--save", "", "--appendonly", "no"], PORTS.redis, 6379);
}

const PROJECT = "demo-shorted-local";
export const FIRESTORE = { host: `127.0.0.1:${PORTS.firestore}`, project: PROJECT };
const EMULATOR = {
  url: "https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.19.8.jar",
  sha256: "9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d",
};
/** The same pinned file as ../community-integration, checked before it runs. */
async function emulatorJar() {
  const file = process.env.FIRESTORE_EMULATOR_JAR ?? path.join(STATE, "downloads", path.basename(EMULATOR.url));
  if (!existsSync(file)) {
    await mkdir(path.dirname(file), { recursive: true });
    // curl, because it takes this machine's own proxy settings.
    execFileSync("curl", ["--fail", "--silent", "--show-error", "--location", "--retry", "2", "--max-time", "180", EMULATOR.url, "--output", file]);
  }
  const found = createHash("sha256").update(readFileSync(file)).digest("hex");
  if (found !== EMULATOR.sha256) throw new Error(`${file} is not the pinned Firestore emulator: delete it and start again`);
  return file;
}
export async function startFirestore() {
  const jar = await emulatorJar();
  const child = start("firestore", "java", ["-Xmx512m", "-jar", jar, "--host", "127.0.0.1", "--port", String(PORTS.firestore), "--project_id", PROJECT, "--single_project_mode", "true"], { env: cleanEnv({ JAVA_TOOL_OPTIONS: "" }) });
  await until("Firestore", () => answers(`http://127.0.0.1:${PORTS.firestore}`), 45, child);
}

// ---------------------------------------------------------------- The Go services

const goEnv = () => ({ ...process.env, GOWORK: "off", GOPRIVATE: "github.com/skunkworq/*" });
export async function buildServices() {
  const out = path.join(STATE, "bin");
  await mkdir(out, { recursive: true });
  await finish("go-build", "go", ["build", "-o", `${out}/`, "./shorts/cmd/server", "./market-data"], { cwd: SERVICES, env: goEnv() });

  // The strategy engine alone: the whole jobs program needs libraries for crawling that nothing here
  // uses. The overlay lends the jobs module a main file without leaving one in it.
  const jobs = path.join(SERVICES, "jobs");
  const main = path.join(STATE, "strategies.go.txt");
  await writeFile(main, STRATEGIES);
  const overlay = path.join(STATE, "overlay.json");
  await writeFile(overlay, JSON.stringify({ Replace: { [path.join(jobs, "cmd/local/main.go")]: main } }));
  await finish("go-build-strategies", "go", ["build", "-overlay", overlay, "-o", path.join(out, "strategies"), "./cmd/local"], { cwd: jobs, env: goEnv() });
}
const STRATEGIES = `package main

import (
	"context"
	"fmt"
	"os"

	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/strategies"
)

func main() {
	if err := strategies.Run(context.Background(), os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
`;

/** The rules, picks and backtests of today, by the job that makes them each night. */
export async function runStrategies(name) {
  for (const mode of ["daily", "backtest"]) {
    const child = start(`strategies-${mode}`, path.join(STATE, "bin/strategies"), ["-mode", mode, "-dry-run=false"], { env: cleanEnv({ DATABASE_URL: postgresUrl(name), STRATEGIES_DRY_RUN: "false" }) });
    // It has written all it will when it settles down to wait for the live API's cache.
    await new Promise((resolve, reject) => {
      let said = "";
      const hear = (part) => { said += part; if (/strategies(?: backtest)?: waiting \d+m/.test(said)) resolve(); };
      child.stdout.on("data", hear);
      child.stderr.on("data", hear);
      child.once("exit", (code) => (code ? reject(new Error(`The strategy job (${mode}) failed: ${said.slice(-600)}`)) : resolve()));
      child.once("error", reject);
    });
    await stop(`strategies-${mode}`);
  }
}
export async function startServices(database, secret) {
  const bin = path.join(STATE, "bin");
  const shared = { DATABASE_URL: postgresUrl(database), INTERNAL_SERVICE_SECRET: secret, INTERNAL_SECRET: secret, ENVIRONMENT: "local", GOTRACEBACK: "single" };
  const api = start("api", path.join(bin, "server"), [], {
    cwd: STATE,
    env: cleanEnv({
      ...shared, APP_PORT: String(PORTS.api),
      APP_STORE_POSTGRES_ADDRESS: `127.0.0.1:${PORTS.postgres}`, APP_STORE_POSTGRES_USERNAME: PG_USER, APP_STORE_POSTGRES_PASSWORD: "local", APP_STORE_POSTGRES_DATABASE: database,
      API_BASE_URL: GATEWAY, OAUTH_CONSENT_URL: `${SITE}/oauth/authorize`, STRATEGY_PUBLIC_SIGNALS_LIMIT: "10", HOUSING_DROP_LISTINGS_ENABLED: "true",
    }),
  });
  const market = start("market-data", path.join(bin, "market-data"), [], { cwd: STATE, env: cleanEnv({ ...shared, PORT: String(PORTS.market) }) });
  await Promise.all([
    until("The API", () => answers(`http://127.0.0.1:${PORTS.api}/health`), 45, api),
    until("The price service", () => answers(`http://127.0.0.1:${PORTS.market}/health`), 45, market),
  ]);
}

// ---------------------------------------------------------------- The site

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const LOOPBACK_ONLY = `--require=${path.join(COMMUNITY, "local-network-only.cjs")}`;

export function siteEnv(secret, { development = false } = {}) {
  const env = cleanEnv({
    NODE_ENV: development ? "development" : "production",
    SKIP_ENV_VALIDATION: "1", NEXT_TELEMETRY_DISABLED: "1", ALLOW_E2E_AUTH: "false",
    NEXTAUTH_URL: SITE, NEXTAUTH_SECRET: secret, AUTH_TRUST_HOST: "true", NEXT_PUBLIC_SITE_URL: SITE,
    INTERNAL_SERVICE_SECRET: secret, INTERNAL_SECRET: secret, REVALIDATION_SECRET: secret, CRON_SECRET: secret,
    REDIS_URL: `redis://127.0.0.1:${PORTS.redis}/0`, RATE_LIMIT_FAIL_OPEN: "true",
    FIRESTORE_EMULATOR_HOST: `127.0.0.1:${PORTS.firestore}`, AUTH_FIREBASE_PROJECT_ID: PROJECT,
    AUTH_FIREBASE_CLIENT_EMAIL: `local@${PROJECT}.iam.gserviceaccount.com`, AUTH_FIREBASE_PRIVATE_KEY: privateKey,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT,
    FLAGGR_API_URL: GATEWAY, FLAGGR_API_KEY: "local", FLAGGR_SERVICE_ID: "local", FLAGGR_ENVIRONMENT: "production",
    NEXT_FONT_GOOGLE_MOCKED_RESPONSES: path.join(COMMUNITY, "font-fixture.cjs"),
  });
  for (const name of ["SHORTS_SERVICE_ENDPOINT", "SHORTS_API_URL", "NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_SHORTS_SERVICE_ENDPOINT", "SHORTED_EDGE_API_URL", "SHORTS_EDGE_API_URL", "NEXT_PUBLIC_EDGE_API_URL", "MARKET_DATA_API_URL", "NEXT_PUBLIC_MARKET_DATA_API_URL", "CHAT_SERVICE_INTERNAL_URL", "NEXT_PUBLIC_CHAT_SERVICE_ENDPOINT"]) env[name] = GATEWAY;
  return env;
}

const NEXT = path.join(WEB, "node_modules/next/dist/bin/next");
const PRISTINE = path.join(STATE, "pristine");

/** What the build was made from: the site's own files, committed or not. */
function sourceId() {
  const git = (...args) => execFileSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 28 });
  const paths = ["web/src", "web/public", "web/vendor", "web/next.config.mjs", "web/tailwind.config.ts", "web/package-lock.json", "content", "docs", "api", "proto"];
  const lines = (text) => text.split("\n").filter(Boolean);
  // By content, so that a commit of the same files changes nothing.
  const files = new Map(lines(git("ls-tree", "-r", "HEAD", "--", ...paths)).map((line) => [line.split("\t")[1], line.split(/\s/)[2]]));
  const changed = [...lines(git("diff", "--name-only", "HEAD", "--", ...paths)), ...lines(git("ls-files", "--others", "--exclude-standard", "--", ...paths))];
  for (const file of changed) {
    if (existsSync(path.join(REPO, file))) files.set(file, git("hash-object", "--", file).trim());
    else files.delete(file);
  }
  const id = createHash("sha256");
  for (const entry of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) id.update(entry.join(" "));
  id.update(SITE);
  return id.digest("hex");
}

/**
 * One production build, kept until the site's own files change. It is made while the API turns
 * every request away, and leaves out the pages that refresh themselves, exactly like the image DeepHost runs
 * (web/Dockerfile), so no page carries figures from an earlier run.
 */
export async function buildSite(secret, { rebuild = false, say = () => {} } = {}) {
  const stamp = path.join(PRISTINE, "source");
  const id = sourceId();
  if (!rebuild && existsSync(stamp) && readFileSync(stamp, "utf8") === id) return false;
  say("Building the site as production does. This takes some minutes, and is kept until the site's files change.");
  const env = { ...siteEnv(secret), NODE_OPTIONS: `${LOOPBACK_ONLY} --max-old-space-size=${process.env.SHORTED_LOCAL_HEAP ?? 6144}` };
  await rm(PRISTINE, { recursive: true, force: true });
  // Answers read by an earlier run, perhaps from the empty data set, are no part of a build.
  await rm(path.join(WEB, ".next/cache/fetch-cache"), { recursive: true, force: true });
  await finish("build", process.execPath, [NEXT, "build", "--no-lint"], { env });
  const dropped = await dropRefreshingPages(path.join(WEB, ".next"));
  say(`Built. ${dropped.length} pages are left for their first visit to draw.`);
  await mkdir(PRISTINE, { recursive: true });
  await cp(path.join(WEB, ".next/server/app"), path.join(PRISTINE, "app"), { recursive: true });
  await writeFile(stamp, id);
  return true;
}

/** Starts the site with nothing drawn or kept from before. */
export async function startSite(secret, { development = false } = {}) {
  const env = { ...siteEnv(secret, { development }), NODE_OPTIONS: `${LOOPBACK_ONLY} --max-old-space-size=2048` };
  if (!development) {
    const app = path.join(WEB, ".next/server/app");
    await rm(app, { recursive: true, force: true });
    await cp(path.join(PRISTINE, "app"), app, { recursive: true });
    // Where Next keeps the pages it has drawn and the answers it has read.
    for (const kept of [".next/server/route-cache", ".next/cache/fetch-cache"]) await rm(path.join(WEB, kept), { recursive: true, force: true });
  }
  // By name: Next takes a rewrite to 127.0.0.1 for one to another site, and the redesign is a rewrite.
  const child = start("site", process.execPath, [NEXT, development ? "dev" : "start", "-p", String(PORTS.next), "-H", "localhost"], { env });
  await until("The site", () => answers(`http://localhost:${PORTS.next}/api/version`), development ? 120 : 60, child);
}
export const envFiles = async () => (await readdir(WEB)).filter((name) => /^\.env(\.|$)/.test(name) && !name.endsWith(".example"));
