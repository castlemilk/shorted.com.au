import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A page wider than the phone slides sideways under the thumb. Two causes were found on
 * twelve pages on 27 December 2026, and neither shows in a unit test of the page itself:
 *
 * 1. A label for screen readers (`sr-only`) is absolutely positioned. Inside a sliding
 *    wrapper that is not positioned, it hangs from the page and widens it.
 * 2. A grid with no column of its own takes its widest child's width, so a title that
 *    should be cut with an ellipsis pushes the grid out.
 */
const SRC = join(__dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "__tests__" || entry.name === "admin" || entry.name === "uplift") return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

const read = (path: string) => readFileSync(join(SRC, path), "utf8");

describe("pages stay as wide as the phone", () => {
  it("positions every sliding table that holds a label for screen readers", () => {
    const loose = sources(SRC).filter((path) => {
      const text = readFileSync(path, "utf8");
      if (!text.includes("sr-only") || !text.includes("<table")) return false;
      return [...text.matchAll(/className=\{?(?:cn\()?\s*["`]([^"`]*\boverflow-x-auto\b[^"`]*)["`]/g)].some(
        ([, classes]) => !/\b(relative|sticky|absolute)\b/.test(classes!),
      );
    });
    expect(loose.map((path) => path.slice(SRC.length + 1))).toEqual([]);
  });

  it.each([
    ["app/learn/[slug]/page.tsx", /relatedArticles\.map/],
    ["app/insider-trading/page.tsx", /<ul className="mt-6 grid/],
  ])("%s gives its list one column that can shrink", (path, list) => {
    const text = read(path);
    const at = text.search(list);
    expect(at).toBeGreaterThan(0);
    expect(text.slice(Math.max(0, at - 120), at + 80)).toContain("grid-cols-1");
  });
});
