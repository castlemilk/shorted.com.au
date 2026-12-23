/**
 * The faces, read from source. next/font sets each as a variable on <html>, and
 * the font stacks read those variables. Jest mocks the root layout, Storybook
 * never applies the next/font class, and the e2e specs load fonts instantly
 * from localhost, so nothing else would notice a rename on either side: every
 * stack would fall back to a system face with every check green.
 *
 * Two looks share the layout (config/ui-variant.mjs). Classic is the site as it
 * was: IBM Plex Mono is the app face (--font-sans), preloaded; Newsreader is the
 * editorial serif, local and never preloaded. The uplift adds Inter and Space
 * Grotesk, never preloaded, so classic's critical path is unchanged; its stacks
 * are declared only under [data-ui="uplift"].
 *
 * Read from source: importing the layout pulls fonts and providers into Jest.
 */
import { readFileSync } from "fs";
import path from "path";

const appDir = path.join(__dirname, "..");
const stylesDir = path.join(__dirname, "..", "..", "styles");
const read = (file: string) => readFileSync(file, "utf8");

const layout = read(path.join(appDir, "layout.tsx"));
const globals = read(path.join(stylesDir, "globals.css"));
const critical = read(path.join(stylesDir, "critical-css.ts"));

/** The options object of a next/font call: `const x = Loader({ ... });`. */
function fontCall(loader: string): string {
  const call = new RegExp(`= ${loader}\\(\\{([\\s\\S]*?)\\}\\);`).exec(layout);
  expect(call).not.toBeNull();
  return call![1]!;
}

/** The declarations of the first rule whose selector is exactly `selector`. */
function block(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("}", start));
}

/** Every value `name` is given in a source. */
function declarations(source: string, name: string): string[] {
  return [...source.matchAll(new RegExp(`${name}:\\s*([^;]+);`, "g"))].map((m) => m[1]!.trim());
}

describe("classic's faces", () => {
  it("loads IBM Plex Mono under --font-plex-mono, preloaded, with its generated fallback face off", () => {
    const options = fontCall("IBM_Plex_Mono");
    expect(options).toContain('variable: "--font-plex-mono"');
    expect(options).toMatch(/subsets:\s*\["latin"\]/);
    expect(options).toMatch(/display:\s*"swap"/);
    expect(options).toMatch(/preload:\s*true/);
    // The figures: Plex's own triangles and arrows, not a generated Arial face
    // that drew them at about twice their width.
    expect(options).toMatch(/adjustFontFallback:\s*false/);
  });

  it("loads Newsreader locally under --font-serif, never preloaded", () => {
    const options = fontCall("localFont");
    expect(options).toContain('variable: "--font-serif"');
    expect(options).toMatch(/preload:\s*false/);
  });

  it.each([
    ["globals.css", block(globals, ":root")],
    ["critical-css.ts", block(critical, ":root")],
  ])("%s sets --font-sans to Plex: the variable first, the family's name as its fallback", (_file, scope) => {
    const values = declarations(scope, "--font-sans");
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) expect(value.startsWith('var(--font-plex-mono, "IBM Plex Mono"),')).toBe(true);
  });

  it("puts classic's two font variables on <html> and no theme class", () => {
    const html = /<html[\s\S]*?className=\{`([^`]*)`\}/.exec(layout);
    expect(html).not.toBeNull();
    const className = html![1]!;
    expect(className).toContain("${fontMono.variable}");
    expect(className).toContain("${fontSerif.variable}");
    // The theme is next-themes' call (defaultTheme "system"), never the server's.
    expect(className).not.toMatch(/\bdark\b/);
    expect(layout).toMatch(/defaultTheme="system"/);
  });
});

describe("the uplift's faces", () => {
  const FACES = [
    { loader: "Inter", variable: "--font-inter", stack: "--font-sans", family: "Inter" },
    { loader: "Space_Grotesk", variable: "--font-space-grotesk", stack: "--font-display", family: "Space Grotesk" },
    { loader: "IBM_Plex_Mono", variable: "--font-plex-mono", stack: "--font-mono", family: "IBM Plex Mono" },
  ] as const;

  it.each(FACES.filter((f) => f.loader !== "IBM_Plex_Mono"))(
    "loads $family under $variable, swapping in and NOT preloaded (classic's critical path is unchanged)",
    ({ loader, variable }) => {
      const options = fontCall(loader);
      expect(options).toContain(`variable: "${variable}"`);
      expect(options).toMatch(/subsets:\s*\["latin"\]/);
      expect(options).toMatch(/display:\s*"swap"/);
      expect(options).toMatch(/preload:\s*false/);
    },
  );

  // Not as next/font classes on <html>, which would change classic's <html>:
  // the inline critical style declares them under the attribute.
  it("declares the uplift's font variables under the attribute in the inline style, not on <html>", () => {
    const className = /<html[\s\S]*?className=\{`([^`]*)`\}/.exec(layout)![1]!;
    expect(className).toBe("${fontMono.variable} ${fontSerif.variable}");
    const rule = /const upliftFontVariables =([\s\S]*?);\n/.exec(layout);
    expect(rule).not.toBeNull();
    const source = rule![1]!.replace(/`\s*\+\s*`/g, "");
    expect(source).toContain(':root[data-ui="uplift"]{');
    expect(source).toContain("--font-inter:${fontInter.style.fontFamily};");
    expect(source).toContain("--font-space-grotesk:${fontSpaceGrotesk.style.fontFamily}}");
    expect(layout).toContain("__html: criticalCSS + upliftFontVariables");
  });

  it.each([
    ["globals.css", block(globals, ':root[data-ui="uplift"]')],
    ["critical-css.ts", block(critical, ':root[data-ui="uplift"]')],
  ])("%s maps each stack to its face under the attribute, the variable first", (_file, scope) => {
    for (const { variable, stack, family } of FACES) {
      const values = declarations(scope, stack);
      expect(values.length).toBeGreaterThan(0);
      for (const value of values) expect(value.startsWith(`var(${variable}, "${family}"),`)).toBe(true);
    }
  });

  it("sets classic's serif utility in the display face under the attribute", () => {
    const values = declarations(block(globals, ':root[data-ui="uplift"]'), "--font-serif");
    expect(values).toHaveLength(1);
    expect(values[0]!.startsWith('var(--font-space-grotesk, "Space Grotesk"),')).toBe(true);
  });
});

describe("the uplift's head script", () => {
  it("renders once, straight after the Discord Activity script, before anything else in <head>", () => {
    const head = layout.slice(layout.indexOf("<head>"), layout.indexOf("</head>"));
    const discord = head.indexOf("discordActivityHeadScript()");
    const variant = head.indexOf("uiVariantHeadScript()");
    expect(discord).toBeGreaterThan(-1);
    expect(variant).toBeGreaterThan(discord);
    expect(head.split("uiVariantHeadScript()")).toHaveLength(2);
    // Nothing but the closing of the Discord script and a comment sits between them.
    const between = head.slice(discord, variant).replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    expect(between.match(/<script/g) ?? []).toHaveLength(1);
    expect(between).not.toMatch(/<(?!script)[A-Za-z]/);
  });
});
