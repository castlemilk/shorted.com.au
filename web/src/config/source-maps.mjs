// Source maps for the browser code, so that Flaggr can show an error at the line somebody wrote.
//
// A release sets SHORTED_SOURCE_MAPS_DIR to a directory outside the build. next.config.mjs then
// makes the maps and hands them to takeSourceMaps, which moves them there before Next draws a page
// or anything packs the build. So no host ever has a map to serve. Without the variable, the build
// makes none and is what it always was. scripts/upload-source-maps.mjs sends them to Flaggr.
//
// Only Node's own modules are imported, on purpose: scripts/tests/source-maps.test.mjs runs where
// nothing under web/ is installed (see build-identity.mjs for the same arrangement).
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

/**
 * Whether a source in a map is this site's own file. Next's own sources are also under a src/, as
 * `webpack://_N_E/../../src/…`.
 *
 * @param {string | undefined} source
 */
export const isOwnSource = (source) => /^webpack:\/\/_N_E\/(\.\/)?src\//.test(source ?? "");

/**
 * Every file under `dir`, as a path relative to it with forward slashes.
 *
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
export async function filesUnder(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

/**
 * A map without the text of its dependencies. Their positions stay, and most of the size goes.
 *
 * @param {{ sources: string[], sourcesContent?: (string | null)[] }} map
 */
export function withoutDependencyText(map) {
  if (!Array.isArray(map.sourcesContent)) return map;
  return {
    ...map,
    sourcesContent: map.sourcesContent.map((text, i) => (isOwnSource(map.sources[i]) ? text : null)),
  };
}

/**
 * @param {string} raw
 * @returns {{ sources: string[], sourcesContent?: (string | null)[] } | null}
 */
function parseSourceMap(raw) {
  /** @type {unknown} */
  const parsed = JSON.parse(raw);
  if (
    parsed &&
    typeof parsed === "object" &&
    "sources" in parsed &&
    Array.isArray(parsed.sources)
  ) {
    return /** @type {{ sources: string[], sourcesContent?: (string | null)[] }} */ (parsed);
  }
  return null;
}

/**
 * Moves the maps of the site's own browser code to `<outDir>/_next/static/…`, the path a browser
 * names in a stack. Every other map there is deleted: styles, which an error never points into, and
 * chunks that hold only dependencies, which are half of them.
 *
 * @param {{ distDir: string, outDir: string }} input
 * @returns {Promise<number>} how many maps were kept
 */
export async function takeSourceMaps({ distDir, outDir }) {
  const served = join(distDir, "static");
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  let kept = 0;
  for (const file of (await filesUnder(served)).filter((name) => name.endsWith(".map"))) {
    const from = join(served, file);
    const map = file.endsWith(".js.map") ? parseSourceMap(await readFile(from, "utf8")) : null;
    if (map?.sources.some(isOwnSource)) {
      const to = join(outDir, "_next", "static", file);
      await mkdir(dirname(to), { recursive: true });
      await writeFile(to, JSON.stringify(withoutDependencyText(map)));
      kept += 1;
    }
    await rm(from);
  }
  return kept;
}
