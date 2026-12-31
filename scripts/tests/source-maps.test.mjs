import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { parse } from "yaml";
import { filesUnder, takeSourceMaps } from "../../web/src/config/source-maps.mjs";
import { checkSourceMaps, connectedProject, jobIdentity, uploadSourceMaps } from "../upload-source-maps.mjs";

const SHA = "6f1d9392cada83e7e910e36a7526e8821db44d36";
const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");
const own = JSON.stringify({
  version: 3,
  mappings: "AAAA",
  sources: ["webpack://_N_E/./src/app/page.tsx", "webpack://_N_E/../node_modules/react/index.js"],
  sourcesContent: ["export default 1", "a dependency"],
});

async function tree(t, files) {
  const dir = await mkdtemp(join(tmpdir(), "maps-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), text);
  }
  return dir;
}

const theirs = JSON.stringify({ version: 3, mappings: "AAAA", sources: ["webpack://_N_E/../node_modules/x/src/index.js", "webpack://_N_E/../../src/client/link.tsx"], sourcesContent: ["a dependency", "a dependency"] });

const build = (extra = {}) => ({
  "static/chunks/app/shorts/[stockCode]/page-1.js": "code",
  "static/chunks/app/shorts/[stockCode]/page-1.js.map": own,
  "static/chunks/framework-1.js": "code",
  "static/chunks/framework-1.js.map": theirs,
  "static/css/a.css": "a{}",
  "static/css/a.css.map": "{}",
  "server/chunks/1.js.map": "a server map, which nobody is served",
  ...extra,
});

test("takes every map out of what is served, and keeps the ones of the site's own code", async (t) => {
  const nextDir = await tree(t, build());
  const dir = join(await tree(t, { "out/left-from-the-last-build.js.map": "{}" }), "out");
  assert.equal(await takeSourceMaps({ distDir: nextDir, outDir: dir }), 1);
  assert.deepEqual(await filesUnder(join(nextDir, "static")), ["chunks/app/shorts/[stockCode]/page-1.js", "chunks/framework-1.js", "css/a.css"]);
  assert.deepEqual(await filesUnder(dir), ["_next/static/chunks/app/shorts/[stockCode]/page-1.js.map"]);
  const map = JSON.parse(await readFile(join(dir, "_next/static/chunks/app/shorts/[stockCode]/page-1.js.map"), "utf8"));
  assert.deepEqual(map.sourcesContent, ["export default 1", null], "a dependency keeps its positions and loses its text");
  assert.equal(map.mappings, "AAAA");
  const { faults, pages, pagesMapped } = await checkSourceMaps({ nextDir, dir });
  assert.deepEqual([faults, pages, pagesMapped], [[], 1, 1]);
});

test("the check names a map that would be served, code that points at one, and a map that leads nowhere", async (t) => {
  const nextDir = await tree(t, build({ "static/chunks/2.js": "code\n//# sourceMappingURL=2.js.map", "standalone/web/.next/static/chunks/3.js.map": "{}" }));
  const { faults } = await checkSourceMaps({ nextDir, dir: await tree(t, { "_next/static/chunks/2.js.map": theirs, "_next/static/chunks/other.js.map": own }) });
  assert.deepEqual(faults.sort(), [
    "_next/static/chunks/2.js.map does not lead back to source code",
    "_next/static/chunks/other.js.map belongs to no file of the build",
    "standalone/web/.next/static/chunks/3.js.map would be served to visitors",
    "static/chunks/2.js tells visitors where its map is",
    "static/chunks/app/shorts/[stockCode]/page-1.js.map would be served to visitors",
    "static/chunks/framework-1.js.map would be served to visitors",
    "static/css/a.css.map would be served to visitors",
  ]);
  const none = await checkSourceMaps({ nextDir: await tree(t, { "static/chunks/1.js": "code" }), dir: await tree(t, {}) });
  assert.deepEqual(none.faults, ["the build made no source maps of the site's own code"]);
});

const MAPS = { id: "p 1", allows: ["sourcemaps"] };
const identity = async () => "signed";

/** A Flaggr that holds `files`, and answers what `reply` returns first. */
function flaggr({ files = [], projects = [MAPS], trusted = true, reply = () => undefined } = {}) {
  const calls = [];
  const fetchImpl = async (url, { method, headers, body }) => {
    const { pathname, searchParams } = new URL(url);
    calls.push({ method, pathname, query: Object.fromEntries(searchParams), headers, maps: body && JSON.parse(gunzipSync(body)).maps });
    const early = reply(calls.length, method);
    if (early instanceof Error) throw early;
    if (early) return early;
    if (pathname === "/api/connections/cuttlefish/identity") return Response.json({ trusted, projects });
    return Response.json(method === "GET" ? { files: files.map((file) => ({ file })) } : {}, { status: method === "GET" ? 200 : 201 });
  };
  return { calls, fetchImpl };
}

test("sends what the release does not have yet, to the connected project", async (t) => {
  const dir = await tree(t, { "_next/static/chunks/[slug]-1.js.map": own, "_next/static/chunks/2.js.map": own });
  const { calls, fetchImpl } = flaggr({ files: ["/_next/static/chunks/2.js"] });
  const result = await uploadSourceMaps({ dir, release: SHA, identity, fetchImpl });
  assert.deepEqual([result.sent, result.already, result.tooBig], [1, 1, []]);
  const [post, ...others] = calls.filter(({ method }) => method === "POST");
  assert.equal(others.length, 0);
  assert.equal(post.pathname, "/api/projects/p%201/sourcemaps");
  assert.deepEqual(post.query, { release: SHA });
  assert.deepEqual(post.maps, [{ file: "/_next/static/chunks/[slug]-1.js", map: JSON.parse(own) }]);
  assert.equal(post.headers.Authorization, "Bearer signed");
  assert.equal(post.headers["Content-Encoding"], "gzip");
});

test("sends a big build in a few requests, each map once", async (t) => {
  const large = JSON.stringify({ ...JSON.parse(own), sourcesContent: ["x".repeat(6 * 1024 * 1024), null] });
  const names = Array.from({ length: 450 }, (_, i) => `_next/static/chunks/${String(i).padStart(3, "0")}.js.map`);
  const dir = await tree(t, { ...Object.fromEntries(names.map((name) => [name, own])), "_next/static/chunks/a.js.map": large, "_next/static/chunks/b.js.map": large });
  const { calls, fetchImpl } = flaggr();
  assert.equal((await uploadSourceMaps({ dir, release: SHA, identity, fetchImpl })).sent, 452);
  const posts = calls.filter(({ method }) => method === "POST").map(({ maps }) => maps.map(({ file }) => file));
  assert.deepEqual(posts.map((files) => files.length), [200, 200, 51, 1], "the second large map would not fit beside the first");
  assert.equal(new Set(posts.flat()).size, 452);
});

test("waits as long as Flaggr asks, tries a lost connection again, and stops at a refusal", async (t) => {
  const dir = await tree(t, { "_next/static/chunks/1.js.map": own });
  const waits = [];
  const sleepImpl = async (ms) => waits.push(ms);
  const slow = flaggr({
    reply: (call) => (call === 3 ? new Response("", { status: 429, headers: { "Retry-After": "17" } }) : call === 4 ? new Error("reset") : undefined),
  });
  assert.equal((await uploadSourceMaps({ dir, release: SHA, identity, fetchImpl: slow.fetchImpl, sleepImpl })).sent, 1);
  assert.deepEqual(waits, [17_000, 4_000]);

  const refused = flaggr({ reply: () => Response.json({ error: "This isn't a valid Cuttlefish identity" }, { status: 403 }) });
  await assert.rejects(uploadSourceMaps({ dir, release: SHA, identity: async () => "secret", fetchImpl: refused.fetchImpl, sleepImpl }), (error) => {
    assert.match(error.message, /\(403\): This isn't a valid Cuttlefish identity$/);
    assert.doesNotMatch(error.message, /secret/);
    return true;
  });
  assert.equal(refused.calls.length, 1);
});

test("sends nothing without a commit, a connection that takes maps, or a run Flaggr trusts", async (t) => {
  const dir = await tree(t, { "_next/static/chunks/1.js.map": own });
  const refuses = async (options, message, release = SHA) => {
    const { calls, fetchImpl } = flaggr(options);
    await assert.rejects(uploadSourceMaps({ dir, release, identity, fetchImpl }), message);
    assert.equal(calls.filter(({ method }) => method === "POST").length, 0);
  };
  await refuses({}, /full commit/, "local");
  await refuses({ projects: [] }, /not connected/);
  await refuses({ projects: [{ id: "a", allows: ["something else"] }] }, /not connected/);
  await refuses({ trusted: false }, /push to main/);
  await refuses({ projects: [MAPS, { ...MAPS, id: "b" }] }, /2 Flaggr projects/);
});

test("asks Cuttlefish for an identity made out to Flaggr, and for another before it runs out", async () => {
  let time = 0;
  const asked = [];
  const fetchImpl = async (url, { headers }) => {
    asked.push({ url, headers });
    return Response.json({ value: `signed ${asked.length}` });
  };
  const env = { ACTIONS_ID_TOKEN_REQUEST_URL: "https://ci.example/token?job=1", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "asks" };
  const get = jobIdentity({ env, fetchImpl, now: () => time });
  assert.deepEqual([await get(), await get()], ["signed 1", "signed 1"]);
  assert.equal(asked[0].url, "https://ci.example/token?job=1&audience=https%3A%2F%2Fflaggr.dev");
  assert.equal(asked[0].headers.Authorization, "Bearer asks");
  time = 4 * 60_000;
  assert.equal(await get(), "signed 2");
  await assert.rejects(jobIdentity({ env: {}, fetchImpl })(), /id-token: write/);
  await assert.rejects(jobIdentity({ env, fetchImpl: async () => Response.json({}) })(), /without an identity/);
});

test("a build learns whether to make maps, and never stops for the answer", async () => {
  assert.deepEqual(await connectedProject({ identity, fetchImpl: flaggr().fetchImpl }), { id: "p 1" });
  const { status, stdout, stderr } = spawnSync(process.execPath, ["scripts/upload-source-maps.mjs", "connected"], {
    cwd: new URL("../..", import.meta.url), encoding: "utf8", env: { PATH: process.env.PATH },
  });
  assert.deepEqual([status, stdout], [0, "false\n"]);
  assert.match(stderr, /no source maps: This job has no identity/);
});

test("a release makes maps only when Flaggr takes them, and never fails for want of them", async () => {
  const { jobs } = parse(await read(".github/workflows/terraform-deploy.yml"));
  const vercel = jobs["deploy-vercel-prod"].steps;
  const deephost = jobs["deploy-deephost-prod"].steps;
  const named = (steps, name) => steps.find((step) => step.name === name);
  for (const step of [named(vercel, "Build and upload production deployment"), named(deephost, "Build shorted-web linux/amd64 image")]) {
    assert.match(step.env.SHORTED_SOURCE_MAPS_DIR, /^\$\{\{ steps\.source-maps\.outputs\.take == 'true' && .+ \|\| '' \}\}$/);
  }
  for (const [steps, build] of [[vercel, "Build and upload production deployment"], [deephost, "Build shorted-web linux/amd64 image"]]) {
    const asks = steps.findIndex(({ id }) => id === "source-maps");
    assert.ok(asks >= 0 && asks < steps.indexOf(named(steps, build)), "asked before the build");
    assert.equal(steps[asks]["continue-on-error"], true);
  }
  const container = named(deephost, "Send DeepHost's source maps to Flaggr").run;
  assert.match(container, /-e ACTIONS_ID_TOKEN_REQUEST_URL -e ACTIONS_ID_TOKEN_REQUEST_TOKEN /);
  for (const [steps, name] of [[vercel, "Send Vercel's source maps to Flaggr"], [deephost, "Send DeepHost's source maps to Flaggr"]]) {
    const step = named(steps, name);
    assert.equal(step["continue-on-error"], true);
    assert.equal(step.env.SHORTED_RELEASE_SHA, "${{ github.sha }}");
    assert.doesNotMatch(step.run, /secrets\./);
  }
});

test("DeepHost's maps come from the same build as its image, and cannot stop the release", async (t) => {
  const { jobs } = parse(await read(".github/workflows/terraform-deploy.yml"));
  const { run } = jobs["deploy-deephost-prod"].steps.find(({ name }) => name === "Build shorted-web linux/amd64 image");
  const release = async (mapsBuild) => {
    const dir = await tree(t, { docker: `#!/bin/sh\necho "$@" >> "$CALLS"\ncase "$*" in *--target*) exit ${mapsBuild};; esac\n`, env: "", calls: "" });
    await chmod(join(dir, "docker"), 0o755);
    const env = { PATH: `${dir}:${process.env.PATH}`, TMPDIR: dir, CALLS: join(dir, "calls"), GITHUB_ENV: join(dir, "env"), GITHUB_SHA: SHA, SHORTED_RELEASE_SHA: SHA, SHORTED_SOURCE_MAPS_DIR: "/source-maps" };
    for (const [, name] of run.matchAll(/\$\{(NEXT_PUBLIC_\w+)\}/g)) env[name] = "test";
    const { status } = spawnSync("bash", ["--norc", "-e", "-c", run], { encoding: "utf8", env });
    return { status, calls: (await readFile(env.CALLS, "utf8")).trim().split("\n"), written: await readFile(env.GITHUB_ENV, "utf8") };
  };
  const good = await release(0);
  assert.equal(good.status, 0);
  assert.equal(good.calls.length, 2);
  const args = (call) => call.match(/--build-arg \S+/g);
  assert.deepEqual(args(good.calls[1]), args(good.calls[0]), "another argument would be another build, with other files");
  assert.match(good.calls[1], /--target source-maps .*-t shorted-web-source-maps:6f1d9392c /);
  assert.match(good.written, /^DEEPHOST_TAG=.*\/shorted-web:6f1d9392c\nSOURCE_MAPS_IMAGE=shorted-web-source-maps:6f1d9392c\n$/);

  const bad = await release(1);
  assert.equal(bad.status, 0);
  assert.doesNotMatch(bad.written, /SOURCE_MAPS_IMAGE/);

  const dockerfile = await read("web/Dockerfile");
  assert.doesNotMatch(dockerfile.slice(dockerfile.indexOf("AS runner")), /source-maps/, "the image that serves visitors has no maps");
});
