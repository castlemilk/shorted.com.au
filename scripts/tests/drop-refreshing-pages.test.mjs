import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { dropRefreshingPages } from "../drop-refreshing-pages.mjs";

async function build(t, routes, files, dynamicRoutes = {}) {
  const dir = await mkdtemp(join(tmpdir(), "next-"));
  t.after(() => rm(dir, { recursive: true }));
  await writeFile(join(dir, "prerender-manifest.json"), JSON.stringify({ routes, dynamicRoutes }));
  for (const file of files) {
    const path = join(dir, "server/app", file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "copy");
  }
  return dir;
}

const left = async (dir) =>
  (await readdir(join(dir, "server/app"), { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(dir, "server/app/").length))
    .sort();

test("drops the copies of pages that refresh, and nothing else", async (t) => {
  const dir = await build(
    t,
    {
      "/": { initialRevalidateSeconds: 3600 },
      "/ownership": { initialRevalidateSeconds: 60 },
      "/ownership/opengraph-image": { initialRevalidateSeconds: 86400 },
      "/terms": { initialRevalidateSeconds: false },
    },
    [
      "index.html", "index.rsc", "index.meta",
      "ownership.html", "ownership.rsc", "ownership.meta", "ownership/page.js",
      "ownership/opengraph-image.body", "ownership/opengraph-image.meta",
      "terms.html", "terms.rsc", "terms.meta",
    ],
  );
  assert.deepEqual(await dropRefreshingPages(dir), ["/", "/ownership", "/ownership/opengraph-image"]);
  assert.deepEqual(await left(dir), ["ownership/page.js", "terms.html", "terms.meta", "terms.rsc"]);
});

test("keeps a page whose addresses are a closed list, which Next only answers from its copy", async (t) => {
  const dir = await build(
    t,
    {
      "/strategies/canslim": { initialRevalidateSeconds: 60, srcRoute: "/strategies/[strategy]" },
      "/housing/nsw": { initialRevalidateSeconds: 60, srcRoute: "/housing/[state]" },
    },
    ["strategies/canslim.html", "housing/nsw.html"],
    { "/strategies/[strategy]": { fallback: false }, "/housing/[state]": { fallback: null } },
  );
  assert.deepEqual(await dropRefreshingPages(dir), ["/housing/nsw"]);
  assert.deepEqual(await left(dir), ["strategies/canslim.html"]);
});

test("stops the build when no page refreshes", async (t) => {
  const dir = await build(t, { "/terms": { initialRevalidateSeconds: false } }, ["terms.html"]);
  await assert.rejects(dropRefreshingPages(dir), /no page that refreshes/);
});

test("the DeepHost image runs it between the build and the copy", async () => {
  const dockerfile = await readFile(new URL("../../web/Dockerfile", import.meta.url), "utf8");
  const at = ["npx next build", "scripts/drop-refreshing-pages.mjs web/.next/standalone/web/.next", "COPY --from=builder"]
    .map((step) => dockerfile.indexOf(step));
  assert.ok(at.every((index) => index > 0), String(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
});
