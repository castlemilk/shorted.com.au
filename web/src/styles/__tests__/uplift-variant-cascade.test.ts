/**
 * @jest-environment node
 */
/**
 * The cascade contract of the UI uplift's Tailwind variants
 * (tailwind.config.ts, docs/feature/ui-uplift/design.md).
 *
 * A shared component keeps classic's classes and ADDS uplift ones:
 * `text-amber-700 dark:text-amber-300 uplift:text-warn`. That only works if one
 * `uplift:` class beats every classic class it sits beside, in both schemes.
 * Tailwind emits `dark:` rules (and breakpoint + state pairs such as
 * `sm:hover:`) after plugin variants, so equal specificity is not enough: at
 * (0,2,0) the classic dark colour won in the dark uplift, and wave B papered
 * over it with ~380 duplicate `uplift-dark:` classes before the variant was
 * fixed. This test compiles real CSS with the project's config and compares
 * selector specificity, so it holds whatever order Tailwind emits rules in.
 */
import postcss from "postcss";
import tailwindcss from "tailwindcss";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const config = require("../../../tailwind.config") as Record<string, unknown>;

type Specificity = [number, number, number];

/** Split a selector list on its top-level commas. */
function splitTopLevel(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function compare(x: Specificity, y: Specificity): number {
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** Selectors Level 4 specificity, enough for what Tailwind generates. */
function specificity(selector: string): Specificity {
  // Escaped characters in class names (`\:`, `\/`, `\[`) are plain name characters.
  let s = selector.replace(/\\./g, "_");
  const total: Specificity = [0, 0, 0];
  // :where() adds nothing; :is()/:not()/:has() add their most specific argument.
  const fn = /:(where|is|not|has|matches)\(/;
  for (let m = fn.exec(s); m; m = fn.exec(s)) {
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let end = open;
    for (; end < s.length; end++) {
      if (s[end] === "(") depth++;
      if (s[end] === ")" && --depth === 0) break;
    }
    if (m[1] !== "where") {
      const best = splitTopLevel(s.slice(open + 1, end))
        .map(specificity)
        .reduce((a, b) => (compare(a, b) >= 0 ? a : b), [0, 0, 0] as Specificity);
      total[0] += best[0];
      total[1] += best[1];
      total[2] += best[2];
    }
    s = s.slice(0, m.index) + s.slice(end + 1);
  }
  const count = (re: RegExp) => {
    const n = (s.match(re) ?? []).length;
    s = s.replace(re, "");
    return n;
  };
  total[1] += count(/\[[^\]]*\]/g); // attributes
  total[2] += count(/::[a-zA-Z-]+/g); // pseudo-elements
  total[1] += count(/:[a-zA-Z-]+/g); // pseudo-classes
  total[0] += count(/#[\w-]+/g); // ids
  total[1] += count(/\.[\w-]+/g); // classes
  total[2] += s.split(/[\s>+~]+/).filter((t) => /^[a-zA-Z][\w-]*$/.test(t)).length; // types
  return total;
}

const CLASSES = [
  "text-amber-700",
  "dark:text-amber-300",
  "sm:hover:text-amber-200",
  "group-hover:text-amber-100",
  "dark:hover:text-amber-400",
  "uplift:text-warn",
  "uplift-dark:text-loss",
  "uplift:hover:text-primary",
  "uplift:group-hover:text-info",
  "classic:font-serif",
];

let rules: Map<string, string[]>;

beforeAll(async () => {
  const result = await postcss([
    tailwindcss({
      ...config,
      content: [{ raw: `<div class="${CLASSES.join(" ")}"></div>`, extension: "html" }],
      safelist: [],
    } as Parameters<typeof tailwindcss>[0]),
  ]).process("@tailwind utilities;", { from: undefined });
  rules = new Map();
  result.root.walkRules((rule) => {
    for (const name of CLASSES) {
      const escaped = "." + name.replace(/[:/[\]]/g, (c) => `\\${c}`);
      if (rule.selector.includes(escaped)) {
        rules.set(name, [...(rules.get(name) ?? []), rule.selector]);
      }
    }
  });
}, 30_000);

/** The single selector Tailwind generated for a class. */
function selectorOf(name: string): string {
  const found = rules.get(name) ?? [];
  expect(found).toHaveLength(1);
  return found[0]!;
}

const spec = (name: string) => specificity(selectorOf(name));

describe("the specificity calculator", () => {
  it.each<[string, Specificity]>([
    [".a", [0, 1, 0]],
    [".a:is(.dark *)", [0, 2, 0]],
    ['html[data-ui="uplift"] .a', [0, 2, 1]],
    [':is([data-ui="uplift"].dark, [data-ui="uplift"] .dark) .a', [0, 3, 0]],
    [".group:hover .a", [0, 3, 0]],
    [":where(.x) .a", [0, 1, 0]],
    [".a\\:b\\/10::before", [0, 1, 1]],
  ])("%s is %j", (selector, expected) => {
    expect(specificity(selector)).toEqual(expected);
  });
});

describe("uplift variants against classic classes", () => {
  it("only ever match under <html data-ui=uplift>", () => {
    for (const name of CLASSES.filter((c) => c.startsWith("uplift"))) {
      expect(selectorOf(name)).toContain('[data-ui="uplift"]');
    }
    expect(selectorOf("classic:font-serif")).toContain(':not([data-ui="uplift"])');
  });

  it("one uplift: class beats a classic dark: class", () => {
    expect(compare(spec("uplift:text-warn"), spec("dark:text-amber-300"))).toBeGreaterThan(0);
  });

  it("one uplift: class beats classic plain and breakpoint + state classes", () => {
    expect(compare(spec("uplift:text-warn"), spec("text-amber-700"))).toBeGreaterThan(0);
    expect(compare(spec("uplift:text-warn"), spec("sm:hover:text-amber-200"))).toBeGreaterThan(0);
  });

  it("uplift-dark: refines uplift: by specificity, not by emission order", () => {
    expect(compare(spec("uplift-dark:text-loss"), spec("uplift:text-warn"))).toBeGreaterThan(0);
    expect(compare(spec("uplift-dark:text-loss"), spec("dark:text-amber-300"))).toBeGreaterThan(0);
  });

  it("classic three-part classes still win over a bare uplift: class, and the uplift's own state class beats them", () => {
    expect(compare(spec("group-hover:text-amber-100"), spec("uplift:text-warn"))).toBeGreaterThan(0);
    expect(compare(spec("dark:hover:text-amber-400"), spec("uplift:text-warn"))).toBeGreaterThan(0);
    expect(compare(spec("uplift:group-hover:text-info"), spec("group-hover:text-amber-100"))).toBeGreaterThan(0);
    expect(compare(spec("uplift:hover:text-primary"), spec("dark:hover:text-amber-400"))).toBeGreaterThan(0);
  });
});
