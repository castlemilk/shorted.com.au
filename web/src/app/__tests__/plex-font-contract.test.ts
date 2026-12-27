/**
 * The IBM Plex Mono contract, read from source. Jest mocks the root layout,
 * Storybook never applies the next/font class, and the e2e specs load fonts
 * instantly from localhost, so nothing else would notice a rename on either
 * side: the stacks would fall back to the system monospace with every check green.
 *
 * Read from source: importing layout pulls fonts and providers into Jest.
 */
import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";

const appDir = path.join(__dirname, "..");
const stylesDir = path.join(__dirname, "..", "..", "styles");
const read = (file: string) => readFileSync(file, "utf8");

const layout = read(path.join(appDir, "layout.tsx"));
const stacks = {
  "globals.css": read(path.join(stylesDir, "globals.css")),
  "critical-css.ts": read(path.join(stylesDir, "critical-css.ts")),
};

describe("IBM Plex Mono as the app face", () => {
  it("is declared by next/font as --font-plex-mono, preloaded, with no generated Arial face", () => {
    const call = /const fontMono = localFont\(\{([\s\S]*?)\}\);/.exec(layout);
    expect(call).not.toBeNull();
    const options = call![1];
    const files = [...options!.matchAll(/path: "([^"]+)", weight: "(\d+)"/g)];
    expect(files.map(([, , weight]) => weight)).toEqual(["400", "500", "600", "700"]);
    for (const [, file] of files) expect(existsSync(path.join(appDir, file!))).toBe(true);
    expect(options).toMatch(/variable:\s*"--font-plex-mono"/);
    expect(options).toMatch(/display:\s*"swap"/);
    expect(options).toMatch(/preload:\s*true/);
    expect(options).toMatch(/adjustFontFallback:\s*false/);
  });

  it("puts that variable on <html>, the element the --font-sans stacks are computed on", () => {
    expect(layout).toMatch(/<html[^>]*className=\{`\$\{fontMono\.variable\}/);
  });

  it.each(Object.entries(stacks))(
    "%s reads the variable, with the literal name as its fallback",
    (_file, source) => {
      const declarations = [...source.matchAll(/--font-sans:\s*([^;]+);/g)].map((m) =>
        m[1].trim(),
      );
      expect(declarations.length).toBeGreaterThan(0);
      for (const declaration of declarations) {
        expect(declaration.startsWith('var(--font-plex-mono, "IBM Plex Mono"),')).toBe(true);
      }
    },
  );
});

// Google answered twice in a day with an address next/font could not read, and the build stopped.
// A release makes the same build.
it("no page asks Google for its letters while the site is built", () => {
  const files = readdirSync(appDir, { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file));
  const asking = files.filter((file) => /from "next\/font\/google"/.test(read(path.join(appDir, file))));
  expect(asking).toEqual([]);
});
