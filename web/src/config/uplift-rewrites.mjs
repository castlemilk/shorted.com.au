import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Set by the middleware on a request it sends to the uplift, and taken off any request that
 * arrives with it (@/lib/uplift/middleware.ts).
 */
export const UPLIFT_REWRITE_HEADER = "x-shorted-uplift-rewrite";

/** `/shorts/[stockCode]` to `/shorts/:stockCode`, and `[[...node]]` to `:node*`. */
const source = (/** @type {string} */ route) =>
  route.replace(/\[\[\.\.\.(\w+)\]\]/g, ":$1*").replace(/\[(\w+)\]/g, ":$1");

/** @returns {string[]} */
function routesUnder(/** @type {string} */ dir, route = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isFile()) return entry.name === "page.tsx" ? [route] : [];
    if (entry.name.startsWith("_")) return [];
    return routesUnder(join(dir, entry.name), entry.name.startsWith("(") ? route : `${route}/${entry.name}`);
  });
}

/**
 * The middleware's rewrite to an uplift page, told to Next a second time.
 *
 * On `next start` (web/Dockerfile) a page with a parameter looks itself up in the prerender
 * manifest by the address the visitor asked for, not by the one the middleware rewrote it to. It
 * finds nothing, so it renders again for every request and answers an unknown stock with a 200.
 * It does apply the rewrites of next.config first, so these rules give it the address. They never
 * choose the look: by the time Next routes the request, its path already starts with /uplift.
 * Vercel's ISR functions are called with the rewritten address, so there they do nothing.
 *
 * @returns {{ source: string; has: { type: "header"; key: string; value: string }[]; destination: string }[]}
 */
export function upliftRewrites(appDir = join(process.cwd(), "src/app")) {
  const tree = join(appDir, "uplift");
  if (!existsSync(tree)) return [];
  return routesUnder(tree)
    .filter((route) => route.includes("["))
    .map(source)
    .map((path) => ({
      source: path,
      has: [{ type: "header", key: UPLIFT_REWRITE_HEADER, value: "1" }],
      destination: `/uplift${path}`,
    }));
}
