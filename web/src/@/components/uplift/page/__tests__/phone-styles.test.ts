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

/** How strongly a selector binds: its classes, then its elements. */
const weight = (selector: string) => {
  const classes = (selector.match(/\.[\w-]+/g) ?? []).length;
  const elements = selector.includes(":is(") ? 1 : (selector.match(/(?<![.\w-])(thead|tbody|tr|th|td)\b/g) ?? []).length;
  return classes * 10 + elements;
};

// base.css insets a heading by 20px and page.css insets a phone's cells by 10. While the first
// won, each heading stood out of line with its figures and took the room of the last column.
test("a phone's table insets a heading as it insets the figures under it", () => {
  const insets = (file: string, find: (rule: Rule) => boolean) => {
    const found: string[] = [];
    postcss.parse(readFileSync(`src/styles/uplift/${file}`, "utf8")).walkRules((rule) => {
      if (find(rule)) found.push(rule.selector);
    });
    return found;
  };
  const sets = (rule: Rule, name: string) => rule.some((node) => node.type === "decl" && node.prop === name);
  const [heading] = insets("base.css", (rule) => rule.selector === ".sh-table thead th" && sets(rule, "padding"));
  const [phone] = insets(
    "page.css",
    (rule) =>
      (rule.parent as AtRule).params === "(max-width: 640px)" &&
      /^\.sh-table\S* :is\(th, td\)$/.test(rule.selector) &&
      sets(rule, "padding-inline"),
  );
  expect(heading).toBeDefined();
  expect(weight(phone!)).toBeGreaterThan(weight(heading!));
});
