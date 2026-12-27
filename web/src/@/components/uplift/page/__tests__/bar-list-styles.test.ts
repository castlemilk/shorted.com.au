import { readFileSync } from "node:fs";
import { globSync } from "glob";
import postcss, { type AtRule, type Rule } from "postcss";

/** Style rules that change a bar's columns, with the screens they hold for. */
function columnRules() {
  return globSync("src/styles/uplift/*.css").flatMap((file) => {
    const found: { file: string; rule: string; screens: string }[] = [];
    postcss.parse(readFileSync(file, "utf8")).walkDecls("grid-template-columns", (decl) => {
      const rule = decl.parent as Rule;
      if (!/\.sh-hbar\b(?!-)/.test(rule.selector)) return;
      const media = rule.parent?.type === "atrule" ? (rule.parent as AtRule).params : "";
      found.push({ file, rule: rule.selector, screens: media });
    });
    return found;
  });
}

// On a phone a bar has its name, then the bar and its figure under it (page.css). A page's own
// columns once held for phones too: the bars shrank to a stub, or their figures fell a line.
test("a page's own columns for its bars leave phones to the shared layout", () => {
  const rules = columnRules();
  expect(rules.length).toBeGreaterThan(3);
  const own = rules.filter(({ rule }) => /^\S+ .*\.sh-hbar$/.test(rule) && !rule.startsWith(".sh-hbars--stack"));
  expect(own.length).toBeGreaterThan(1);
  expect(own.filter(({ screens }) => !screens.includes("min-width: 641px"))).toEqual([]);
});
