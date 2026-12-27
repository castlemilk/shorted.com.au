/** @jest-environment node */
import { readFileSync } from "fs";
import { basename } from "path";
import { globSync } from "glob";
import postcss, { type PluginCreator } from "postcss";

const sheets = globSync("src/styles/uplift/*.css").map((file) => ({
  file: basename(file),
  root: postcss.parse(readFileSync(file, "utf8")),
}));

describe("how the redesign moves", () => {
  it("takes its timings from the shared ones", () => {
    const own: string[] = [];
    for (const { file, root } of sheets) {
      root.walkDecls(/^(transition|animation)$/, (decl) => {
        // What runs for longer than a second is a scene or a wait, not an answer to a hand.
        if (/infinite|sh-going/.test(decl.value)) return;
        for (const [, number, unit] of decl.value.matchAll(/(?<![\w.-])(\d*\.?\d+)(m?s)\b/g)) {
          if (Number(number) * (unit === "ms" ? 0.001 : 1) < 1) own.push(`${file}: ${decl.value}`);
        }
      });
    }
    expect(own).toEqual([]);
  });

  it("has each set of keyframes that it names", () => {
    const named = new Set<string>();
    const always = new Set<string>();
    for (const { file, root } of sheets) {
      const here = new Set<string>();
      root.walkAtRules("keyframes", (rule) => {
        here.add(rule.params);
        if (/^(base|motion)\.css$/.test(file)) always.add(rule.params);
      });
      root.walkDecls("animation", (decl) => {
        const name = /\bsh-[\w-]+/.exec(decl.value.replace(/var\([^)]*\)/g, ""))?.[0];
        if (name && !here.has(name)) named.add(name);
      });
    }
    expect([...named].filter((name) => !always.has(name))).toEqual([]);
  });

  it("does not move for a visitor who asked for less motion", () => {
    const still: Record<string, string> = {};
    const { root } = sheets.find(({ file }) => file === "motion.css")!;
    root.walkAtRules("media", (rule) => {
      if (!rule.params.includes("prefers-reduced-motion")) return;
      rule.walkDecls(/^--/, (decl) => {
        still[decl.prop] = decl.value;
      });
    });
    expect(still).toEqual({ "--press": "1", "--press-tile": "1", "--shift": "0px", "--slide": "0s" });
  });
});

describe("hover-needs-a-pointer", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const plugin = require("../../../../../postcss/hover-needs-a-pointer.cjs") as PluginCreator<void>;
  // The build runs it with the postcss that Next brings, which is another copy of it.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nextPostcss = require(require.resolve("postcss", { paths: [require.resolve("next/package.json")] })) as typeof postcss;
  const built = async (css: string, from: string) =>
    (await nextPostcss([plugin()]).process(css, { from })).css.replace(/\s+/g, "");

  it("keeps a tapped chip on a phone from looking picked", async () => {
    expect(await built(".sh-a:hover, .sh-a:focus-visible { color: red }", "/x/styles/uplift/a.css")).toBe(
      ".sh-a:focus-visible{color:red}@media(hover:hover){.sh-a:hover{color:red}}",
    );
  });

  it("leaves today's sheets alone", async () => {
    const css = "a:hover{color:red}";
    expect(await built(css, "/x/styles/globals.css")).toBe(css);
  });
});
