#!/usr/bin/env node
/**
 * Sends a release's source maps to Flaggr, or checks the ones a build made.
 *
 *   connected            prints whether Flaggr takes this job's maps: true or false, never a failure
 *   upload <maps>        sends each map that this release does not have yet
 *   check <.next> <maps> fails when a map could be served, or when one leads back to no source
 *
 * There is no token to keep. Cuttlefish signs an identity for the job that lasts minutes, and Flaggr
 * takes maps from it because the two projects are connected (docs/observability/flaggr-browser.md).
 *
 * upload also reads $SHORTED_RELEASE_SHA, the release the page names
 * (web/src/@/components/flaggr-analytics.tsx). Vercel and DeepHost each build the same commit and
 * get different files, so both upload under that one release.
 *
 * It needs nothing installed: the DeepHost release runs it in a bare Node image (web/Dockerfile).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { filesUnder, isOwnSource } from "../web/src/config/source-maps.mjs";

export const FLAGGR = "https://flaggr.dev";
/** What one request may hold: 4 MB gzipped and 64 MB unpacked is Flaggr's limit. */
const MAX_BYTES = 4 * 1024 * 1024;
const BATCH = { maps: 200, bytes: 10 * 1024 * 1024 };
const TIMEOUT_MS = 60_000;

/** Cuttlefish's identities last five minutes. A long upload asks for another before that. */
const IDENTITY_MS = 3 * 60_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks again after a busy server or a lost connection, and after a "too many" as late as Flaggr says. */
async function ask(url, options, { fetchImpl, sleepImpl, attempts = 6, who = "Flaggr" }) {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetchImpl(url, { ...options, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((error) => ({ error }));
    if (res.ok) return res;
    const again = res.error || res.status === 429 || res.status >= 500;
    if (!again || attempt >= attempts) {
      // Flaggr says why it refuses, in a sentence of its own. Anything longer is not that.
      const { error: why } = res.error ? {} : await res.json().catch(() => ({}));
      const reason = typeof why === "string" && why.length < 300 ? `: ${why.replace(/\s+/g, " ")}` : "";
      throw new Error(`${who} did not answer ${options.method} ${new URL(url).pathname} (${res.error ? res.error.message : res.status})${reason}`);
    }
    const wait = Number(res.headers?.get("retry-after"));
    await sleepImpl(wait > 0 ? Math.min(wait, 60) * 1000 : attempt * 2000);
  }
}

/**
 * Asks Cuttlefish for this job's identity, made out to Flaggr and nobody else, and asks again once it
 * is no longer fresh. The workflow's `id-token: write` puts both variables in the job.
 */
export function jobIdentity({ env = process.env, audience = FLAGGR, fetchImpl = fetch, sleepImpl = sleep, now = Date.now } = {}) {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: token } = env;
  let kept;
  return async () => {
    if (kept && now() - kept.at < IDENTITY_MS) return kept.value;
    if (!url || !token) throw new Error("This job has no identity to ask for: it needs id-token: write, on Cuttlefish");
    const at = now();
    const from = new URL(url);
    from.searchParams.set("audience", audience);
    const res = await ask(from.href, { method: "GET", headers: { Authorization: `Bearer ${token}` } }, { fetchImpl, sleepImpl, who: "Cuttlefish" });
    const { value } = await res.json();
    if (typeof value !== "string" || value === "") throw new Error("Cuttlefish answered without an identity");
    kept = { value, at };
    return value;
  };
}

/** The Flaggr project that is connected to this job's project and takes its maps, or why there is none. */
export async function connectedProject({ identity, flaggr = FLAGGR, fetchImpl = fetch, sleepImpl = sleep, attempts }) {
  const headers = { Authorization: `Bearer ${await identity()}` };
  const res = await ask(`${flaggr}/api/connections/cuttlefish/identity`, { method: "GET", headers }, { fetchImpl, sleepImpl, attempts });
  const { trusted, projects = [] } = await res.json();
  const taking = projects.filter(({ allows }) => allows?.includes("sourcemaps"));
  if (taking.length === 0) return { reason: "this project is not connected to Flaggr" };
  if (!trusted) return { reason: "Flaggr only takes maps from a push to main" };
  if (taking.length > 1) return { reason: `this project is connected to ${taking.length} Flaggr projects that take maps, and it must be one` };
  return { id: taking[0].id };
}

/** The maps in groups that fit one request. Maps gzip to about a third, so 10 MB of them fits in 4. */
async function* batches(dir, files) {
  let maps = [];
  let bytes = 0;
  for (const file of files) {
    const text = await readFile(join(dir, file), "utf8");
    if (maps.length > 0 && (maps.length >= BATCH.maps || bytes + text.length > BATCH.bytes)) {
      yield maps;
      maps = [];
      bytes = 0;
    }
    maps.push({ file: `/${file.replace(/\.map$/, "")}`, map: JSON.parse(text) });
    bytes += text.length;
  }
  if (maps.length > 0) yield maps;
}

export async function uploadSourceMaps({ dir, release, identity, flaggr = FLAGGR, fetchImpl = fetch, sleepImpl = sleep }) {
  if (!/^[a-f0-9]{40}$/.test(release ?? "")) throw new Error("SHORTED_RELEASE_SHA must be the full commit the site was built from");
  const send = async (url, options = {}) =>
    ask(url, { method: "GET", ...options, headers: { ...options.headers, Authorization: `Bearer ${await identity()}` } }, { fetchImpl, sleepImpl });

  // The connection says which project, so it needs no setting of its own.
  const project = await connectedProject({ identity, flaggr, fetchImpl, sleepImpl });
  if (!project.id) throw new Error(`No maps were sent: ${project.reason}`);
  const url = `${flaggr}/api/projects/${encodeURIComponent(project.id)}/sourcemaps?${new URLSearchParams({ release })}`;

  // File names carry a hash of what is in them, so one that this release already has is the same file.
  const { files = [] } = await (await send(url)).json();
  const there = new Set(files.map(({ file }) => file));
  const all = (await filesUnder(dir)).filter((file) => file.endsWith(".js.map"));
  const waiting = all.filter((file) => !there.has(`/${file.replace(/\.map$/, "")}`));
  const result = { sent: 0, bytes: 0, already: all.length - waiting.length, tooBig: [] };

  for await (const maps of batches(dir, waiting)) {
    const body = gzipSync(JSON.stringify({ maps }), { level: 9 });
    if (body.length > MAX_BYTES) {
      result.tooBig.push(...maps.map(({ file }) => file));
      continue;
    }
    await send(url, { method: "POST", headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" }, body });
    result.sent += maps.length;
    result.bytes += body.length;
  }
  return result;
}

/** What is wrong with a build that was asked for maps, and how big they are. */
export async function checkSourceMaps({ nextDir, dir }) {
  const faults = [];
  const served = (await filesUnder(nextDir)).filter((file) => /(^|\/)static\//.test(file) && !file.startsWith("cache/"));
  for (const file of served) {
    if (file.endsWith(".map")) faults.push(`${file} would be served to visitors`);
    if (!file.endsWith(".js")) continue;
    const end = (await readFile(join(nextDir, file), "utf8")).slice(-300);
    if (/\/\/# sourceMappingURL=/.test(end)) faults.push(`${file} tells visitors where its map is`);
  }

  const there = new Set(served);
  const maps = await filesUnder(dir);
  if (maps.length === 0) faults.push("the build made no source maps of the site's own code");
  let bytes = 0;
  let gzipped = 0;
  for (const file of maps) {
    if (!there.has(file.replace(/^_next\//, "").replace(/\.map$/, ""))) faults.push(`${file} belongs to no file of the build`);
    const text = await readFile(join(dir, file));
    bytes += text.length;
    gzipped += gzipSync(text, { level: 9 }).length;
    const { mappings, sources, sourcesContent = [] } = JSON.parse(text);
    if (!mappings || !sources.some((source, i) => isOwnSource(source) && sourcesContent[i])) faults.push(`${file} does not lead back to source code`);
  }
  // Every page is a chunk that holds the page's own code, or that only loads others.
  const pages = served.filter((file) => /^static\/chunks\/app\/.*\/page-[^/]+\.js$/.test(file));
  const mapped = new Set(maps);
  return { faults, maps: maps.length, bytes, gzipped, pages: pages.length, pagesMapped: pages.filter((file) => mapped.has(`_next/${file}.map`)).length };
}

const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const commands = {
  // The build asks this first, to make maps only when somebody takes them. Whatever goes wrong, the
  // release goes on without them. The answer is alone on stdout, and the reason goes to stderr.
  async connected() {
    const { id, reason } = await connectedProject({ identity: jobIdentity(), attempts: 3 }).catch((error) => ({ reason: error.message }));
    console.error(id ? "Flaggr takes this release's source maps." : `This release has no source maps: ${reason}.`);
    console.log(Boolean(id));
  },
  async upload(dir) {
    const { sent, bytes, already, tooBig } = await uploadSourceMaps({
      dir,
      release: process.env.SHORTED_RELEASE_SHA,
      identity: jobIdentity(),
    });
    for (const file of tooBig) console.log(`::warning::${file} did not fit in one request to Flaggr.`);
    console.log(`Sent ${sent} source maps (${megabytes(bytes)} gzipped). Flaggr already had ${already}.`);
  },
  async check(nextDir, dir) {
    const { faults, maps, bytes, gzipped, pages, pagesMapped } = await checkSourceMaps({ nextDir, dir });
    console.log(`${maps} source maps, ${megabytes(bytes)}, ${megabytes(gzipped)} gzipped. ${pagesMapped} of ${pages} page files have one.`);
    if (faults.length > 0) throw new Error(`${faults.length} faults:\n${faults.slice(0, 20).join("\n")}`);
  },
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const [name, ...args] = process.argv.slice(2);
  const command = commands[name];
  if (!command || args.length !== command.length) {
    console.error("Usage: upload-source-maps.mjs connected | upload <maps> | check <.next> <maps>");
    process.exit(2);
  }
  command(...args).catch((err) => {
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
