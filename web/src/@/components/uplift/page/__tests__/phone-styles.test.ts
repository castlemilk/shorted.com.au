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

/** What the rules for one selector say on a phone, the later over the earlier. */
function onPhone(file: string, selector: string) {
  const found: Record<string, string> = {};
  postcss.parse(readFileSync(`src/styles/uplift/${file}`, "utf8")).walkRules((rule) => {
    const screens = rule.parent?.type === "atrule" ? (rule.parent as AtRule).params : "";
    if (rule.selector !== selector || !["", "(max-width: 640px)"].includes(screens)) return;
    rule.walkDecls((decl) => {
      found[decl.prop] = decl.value;
    });
  });
  return found;
}

// The two buttons of a holding stood side by side, 23px past the edge of a 390px phone.
test("a holding's buttons are under each other and stay in sight", () => {
  expect(onPhone("ideas.css", ".sh-holdings .sh-rowtools")).toMatchObject({ "flex-direction": "column" });
  expect(onPhone("ideas.css", ".sh-holdings.sh-table :is(td, th):last-child")).toMatchObject({
    position: "sticky",
    right: "0",
    background: "var(--surface-raised)",
  });
});

// A name that may not wrap made its column as wide as the longest company on the page.
test("a company's name leaves room for its figures on a page kept from the current site", () => {
  const { "max-width": width } = onPhone("kept-page.css", ".sh-keptpage tbody th > .min-w-0");
  expect(parseInt(width ?? "999")).toBeLessThan(140);
  for (const table of ["short-flow/gross-short-flow-explorer", "cash-runway/cash-runway-explorer"]) {
    const source = readFileSync(`src/@/components/${table}.tsx`, "utf8");
    expect(source).toMatch(/<th\s+scope="row"[^>]*>\s*<div className="min-w-0">/);
  }
});

// Small tiles of a fund's map printed their names over each other.
test("a tile of a fund's map prints only what fits in it", () => {
  const sheet = postcss.parse(readFileSync("src/styles/uplift/people.css", "utf8"));
  const tile = '.sh-bench [role="button"][data-code]';
  const hidden: { selector: string; when: string }[] = [];
  let container = "";
  sheet.walkRules((rule) => {
    rule.walkDecls((decl) => {
      if (rule.selector === tile && decl.prop === "container") container = decl.value;
      if (decl.prop === "display" && decl.value === "none" && rule.selector.startsWith(tile)) {
        hidden.push({ selector: rule.selector, when: (rule.parent as AtRule).params });
      }
    });
  });
  expect(container).toBe("fund-tile / size");
  // "10.2%" is 30px wide and a line 12.5px high, with 4px of air on each side.
  expect(hidden).toEqual([
    { selector: `${tile} > span:last-child`, when: "fund-tile (max-width: 37px) or (max-height: 31px)" },
    { selector: `${tile} > span`, when: "fund-tile (max-width: 27px) or (max-height: 17px)" },
  ]);
});
