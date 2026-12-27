import { readFileSync } from "node:fs";
import { globSync } from "glob";
import postcss, { type Rule } from "postcss";

const sheets = globSync("src/styles/uplift/*.css").map((file) => postcss.parse(readFileSync(file, "utf8")));

/** The tokens of one theme: the first block has the light ones, `.dark` has its own over them. */
function tokens(dark: boolean) {
  const found = new Map<string, string>();
  postcss.parse(readFileSync("src/styles/uplift/base.css", "utf8")).walkRules((rule) => {
    if (!rule.selector.startsWith(":is(") || !rule.selector.includes(":has(.sh-root)")) return;
    if (rule.selector.includes(".dark") && !dark) return;
    rule.each((node) => {
      if (node.type === "decl" && node.prop.startsWith("--")) found.set(node.prop, node.value);
    });
  });
  return found;
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

const valueOf = (rule: Rule, props: string[]) => {
  let value: string | undefined;
  rule.each((node) => {
    if (node.type === "decl" && props.includes(node.prop)) value = node.value;
  });
  return value;
};

/** Every coral control that takes another ground under the pointer, with that ground. */
function hovers() {
  const resting = new Set<string>();
  const found: { selector: string; ground: string }[] = [];
  for (const sheet of sheets) {
    sheet.walkRules((rule) => {
      if (valueOf(rule, ["color"]) === "var(--on-coral)") rule.selectors.forEach((one) => resting.add(one));
    });
  }
  for (const sheet of sheets) {
    sheet.walkRules(/:(hover|active)/, (rule) => {
      const ground = valueOf(rule, ["background", "background-color"]);
      if (!ground || valueOf(rule, ["color"])) return;
      for (const selector of rule.selectors) {
        if (resting.has(selector.replace(/:(hover|active)/g, ""))) found.push({ selector, ground });
      }
    });
  }
  return found;
}

// The words stay black while the ground went to the dark red that is meant for text: 3.2 to 1.
test.each([
  ["light", false],
  ["dark", true],
])("the words on a coral button can be read under the pointer, in %s", (_, dark) => {
  const theme = tokens(dark);
  const read = (value: string) => value.replace(/^var\((--[\w-]+)\)$/, (_all, name: string) => theme.get(name) ?? name);
  expect(hovers().length).toBeGreaterThan(3);
  const weak = hovers()
    .map(({ selector, ground }) => ({ selector, ratio: contrast(read(ground), read("var(--on-coral)")) }))
    .filter(({ ratio }) => !(ratio >= 4.5));
  expect(weak).toEqual([]);
});
