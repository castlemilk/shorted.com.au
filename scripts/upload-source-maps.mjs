#!/usr/bin/env node
/**
 * Sends a release's source maps to Flaggr, or checks the ones a build made.
 *
 *   upload <maps>        sends each map that this release does not have yet
 *   check <.next> <maps> fails when a map could be served, or when browser code has no map
 *
 * upload reads $FLAGGR_SOURCEMAPS_TOKEN (a project API token that can write) and $SHORTED_RELEASE_SHA,
 * the release the page names (web/src/@/components/flaggr-analytics.tsx). Vercel and DeepHost each
 * build the same commit and get different files, so both upload under that one release.
 *
 * It needs nothing installed: the DeepHost release runs it in a bare Node image (web/Dockerfile).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { filesUnder } from "../web/src/config/source-maps.mjs";

export const FLAGGR = "https://flaggr.dev";
/** What Flaggr takes for one map, gzipped. */
const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

/** The path as a browser prints it in a stack: Next encodes each part, so [slug] arrives as %5Bslug%5D. */
export const browserPath = (file) => `/${file.replace(/\.map$/, "").split("/").map(encodeURIComponent).join("/")}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Flaggr takes 120 writes a minute from one address, and both hosts release from the same one. So a
 * refusal for that waits as long as Flaggr says. A busy server or a lost connection is tried again.
 */
async function ask(url, options, { fetchImpl, sleepImpl, attempts = 6 }) {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetchImpl(url, { ...options, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((error) => ({ error }));
    if (res.ok) return res;
    const again = res.error || res.status === 429 || res.status >= 500;
    if (!again || attempt >= attempts) {
      throw new Error(`Flaggr did not answer ${options.method} ${new URL(url).pathname} (${res.error ? res.error.message : res.status})`);
    }
    const wait = Number(res.headers?.get("retry-after"));
    await sleepImpl(wait > 0 ? Math.min(wait, 60) * 1000 : attempt * 2000);
  }
}

export async function uploadSourceMaps({ dir, release, token, flaggr = FLAGGR, fetchImpl = fetch, sleepImpl = sleep, workers = 3 }) {
  if (!/^[a-f0-9]{40}$/.test(release ?? "")) throw new Error("SHORTED_RELEASE_SHA must be the full commit the site was built from");
  if (!token?.trim()) throw new Error("FLAGGR_SOURCEMAPS_TOKEN is not set");
  const headers = { Authorization: `Bearer ${token.trim()}` };
  const send = (url, options = {}) => ask(url, { method: "GET", ...options, headers: { ...headers, ...options.headers } }, { fetchImpl, sleepImpl });

  // A project token sees its own project and no other, so the project needs no setting of its own.
  const { projects = [] } = await (await send(`${flaggr}/api/projects`)).json();
  if (projects.length !== 1) throw new Error(`FLAGGR_SOURCEMAPS_TOKEN must be a project API token: it reaches ${projects.length} projects`);
  const maps = `${flaggr}/api/projects/${encodeURIComponent(projects[0].id)}/sourcemaps`;

  // File names carry a hash of what is in them, so one that this release already has is the same file.
  const { files = [] } = await (await send(`${maps}?${new URLSearchParams({ release })}`)).json();
  const there = new Set(files.map(({ file }) => file));
  const all = (await filesUnder(dir)).filter((file) => file.endsWith(".js.map"));
  const waiting = all.filter((file) => !there.has(browserPath(file)));
  const result = { sent: 0, bytes: 0, already: all.length - waiting.length, tooBig: [] };

  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let file = waiting.shift(); file; file = waiting.shift()) {
        const body = gzipSync(await readFile(join(dir, file)), { level: 9 });
        if (body.length > MAX_BYTES) {
          result.tooBig.push(file);
          continue;
        }
        await send(`${maps}?${new URLSearchParams({ release, file: browserPath(file) })}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" },
          body,
        });
        result.sent += 1;
        result.bytes += body.length;
      }
    }),
  );
  return result;
}

/** What is wrong with a build that was asked for maps, and how big they are. */
export async function checkSourceMaps({ nextDir, dir }) {
  const faults = [];
  const served = (await filesUnder(nextDir)).filter((file) => /(^|\/)static\//.test(file) && !file.startsWith("cache/"));
  for (const file of served.filter((name) => name.endsWith(".map"))) faults.push(`${file} would be served to visitors`);

  const maps = new Set(await filesUnder(dir));
  let own = 0;
  let bytes = 0;
  let gzipped = 0;
  for (const file of served.filter((name) => name.startsWith("static/chunks/") && name.endsWith(".js"))) {
    const code = await readFile(join(nextDir, file), "utf8");
    if (/\/\/# sourceMappingURL=/.test(code.slice(-300))) faults.push(`${file} tells visitors where its map is`);
    // Two kinds have none: the polyfills, which Next copies in as they are, and a chunk of a few
    // hundred bytes with no code of its own, which only loads others.
    if (!maps.has(`_next/${file}.map`) && code.length > 1024 && !/\/polyfills-/.test(file)) faults.push(`${file} has no map`);
  }
  for (const file of maps) {
    const text = await readFile(join(dir, file));
    bytes += text.length;
    gzipped += gzipSync(text, { level: 9 }).length;
    const { sources, sourcesContent = [] } = JSON.parse(text);
    if (sources.some((source, i) => /\/src\//.test(source) && !/node_modules/.test(source) && sourcesContent[i])) own += 1;
  }
  if (own === 0) faults.push("no map holds the site's own code");
  return { faults, maps: maps.size, own, bytes, gzipped };
}

const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const commands = {
  async upload(dir) {
    const { sent, bytes, already, tooBig } = await uploadSourceMaps({
      dir,
      release: process.env.SHORTED_RELEASE_SHA,
      token: process.env.FLAGGR_SOURCEMAPS_TOKEN,
    });
    for (const file of tooBig) console.log(`::warning::${file} is over 4 MB gzipped, so Flaggr cannot take it.`);
    console.log(`Sent ${sent} source maps (${megabytes(bytes)} gzipped). Flaggr already had ${already}.`);
  },
  async check(nextDir, dir) {
    const { faults, maps, own, bytes, gzipped } = await checkSourceMaps({ nextDir, dir });
    console.log(`${maps} source maps, ${megabytes(bytes)}, ${megabytes(gzipped)} gzipped. ${own} hold the site's own code.`);
    if (faults.length > 0) throw new Error(`${faults.length} faults:\n${faults.slice(0, 20).join("\n")}`);
  },
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const [name, ...args] = process.argv.slice(2);
  const command = commands[name];
  if (!command || args.length !== command.length) {
    console.error("Usage: upload-source-maps.mjs upload <maps> | check <.next> <maps>");
    process.exit(2);
  }
  command(...args).catch((err) => {
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
