#!/usr/bin/env node
/**
 * Takes the pages that refresh themselves out of a standalone Next.js build.
 *
 * `next build` draws every such page once and ships the copy. The build of the DeepHost image
 * gets no answer from the API, so those copies hold no data, and Next serves the shipped copy
 * to the first visitor of each running copy of the site while it draws the real one. Vercel's
 * release refreshes them after a deploy; one call cannot reach every copy on DeepHost.
 *
 * With no copy to serve, Next draws the page for that first visitor and keeps it from then on.
 * Pages that never refresh stay as they were built. So do those with `dynamicParams = false`
 * (the strategies): Next answers 404 for them when their copy is gone.
 *
 * Usage: node scripts/drop-refreshing-pages.mjs web/.next/standalone/web/.next
 */
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

const COPIES = [".html", ".rsc", ".meta", ".body"];

export async function dropRefreshingPages(nextDir) {
  const { routes, dynamicRoutes } = JSON.parse(await readFile(join(nextDir, "prerender-manifest.json"), "utf8"));
  const dropped = [];
  for (const [route, { initialRevalidateSeconds, srcRoute }] of Object.entries(routes)) {
    if (typeof initialRevalidateSeconds !== "number" || dynamicRoutes[srcRoute]?.fallback === false) continue;
    const file = join(nextDir, "server", "app", route === "/" ? "index" : route);
    await Promise.all(COPIES.map((extension) => rm(`${file}${extension}`, { force: true })));
    dropped.push(route);
  }
  // The site has dozens. None means that Next moved them, and the empty copies would ship again.
  if (dropped.length === 0) throw new Error(`${nextDir} lists no page that refreshes itself`);
  return dropped;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dropped = await dropRefreshingPages(process.argv[2]);
  console.log(`Left ${dropped.length} pages for their first visit to draw.`);
}
