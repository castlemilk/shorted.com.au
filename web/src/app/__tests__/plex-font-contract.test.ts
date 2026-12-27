/**
 * The IBM Plex Mono contract, read from source. Jest mocks the root layout,
 * Storybook never applies the next/font class, and the e2e specs load fonts
 * instantly from localhost, so nothing else would notice a rename on either
 * side: the stacks would fall back to the system monospace with every check green.
 *
 * Read from source: importing layout pulls fonts and providers into Jest.
 */
import { existsSync, readFileSync } from "fs";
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
    for (const weight of ["400", "500", "600", "700"]) {
      const file = `../fonts/ibm-plex-mono/IBMPlexMono-Latin-${weight}.woff2`;
      expect(options).toContain(`{ path: "${file}", weight: "${weight}" }`);
      expect(existsSync(path.join(appDir, file))).toBe(true);
    }
    expect(options).toMatch(/variable:\s*"--font-plex-mono"/);
    expect(options).toMatch(/display:\s*"swap"/);
    expect(options).toMatch(/preload:\s*true/);
    expect(options).toMatch(/adjustFontFallback:\s*false/);
  });

  // Google Fonts has answered a build with an address next/font cannot read, which stops a release.
  it("asks Google for no face", () => {
    for (const file of ["layout.tsx", "uplift/layout.tsx"]) expect(read(path.join(appDir, file))).not.toContain(`from "next/font/google"`);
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
