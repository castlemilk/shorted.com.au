/// <reference types="jest" />

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ALL_TOKENS, CHART_TOKENS, MEANING_TOKENS } from "../design-tokens";
import { SERIES_HEX_DARK } from "~/@/components/charts/chart-theme";
import { criticalCSS } from "~/styles/critical-css";

/**
 * The uplift's token registry documents VALUES, and three other places repeat
 * some of them as literals: the critical CSS inlined in <head>, the share
 * card's series colours, and the semantic-* pair. A copy that drifts is worse
 * than none, so each is held to globals.css's uplift blocks here. (Classic's
 * registry and blocks: lib/__tests__/design-tokens.test.ts.)
 */
const CSS = readFileSync(join(process.cwd(), "src", "styles", "globals.css"), "utf8");

/** The declarations of the first rule whose selector list starts with `selector`. */
function block(source: string, selector: string): string {
  const start = source.indexOf(selector);
  expect(start).toBeGreaterThan(-1);
  const open = source.indexOf("{", start);
  const end = source.indexOf("}", open);
  return source.slice(open + 1, end);
}

/** A token's value in a block; the last declaration wins, as in the cascade. */
function declared(scope: string, name: string): string | null {
  let value: string | null = null;
  for (const m of scope.matchAll(new RegExp(`--${name}:\\s*([^;]+);`, "g"))) value = m[1]!.trim();
  return value;
}

const LIGHT = ':root[data-ui="uplift"] {';
const DARK = ':root[data-ui="uplift"].dark {';
/** globals.css opens its uplift dark rule with a selector list; the critical CSS with the one selector. */
const DARK_LIST = ':root[data-ui="uplift"].dark,\n  [data-ui="uplift"] .dark {';
const THEME = { light: block(CSS, LIGHT), dark: block(CSS, DARK_LIST) } as const;

/** An HSL triplet as an upper-case hex colour. */
function tripletToHex(triplet: string): string {
  const [h, s, l] = triplet.split(/\s+/).map((part) => parseFloat(part)) as [number, number, number];
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = l / 100 - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`.toUpperCase();
}

describe("the uplift's token registry", () => {
  it.each(ALL_TOKENS.map((token) => [token.name, token] as const))(
    "--%s carries the value globals.css declares, in both themes",
    (_name, token) => {
      expect(declared(THEME.light, token.name)).toBe(token.light);
      expect(declared(THEME.dark, token.name)).toBe(token.dark);
    },
  );

  it("lists a token once", () => {
    const names = ALL_TOKENS.map((token) => token.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("copies of an uplift token's value", () => {
  it("keeps the critical CSS's uplift tokens equal to the stylesheet's", () => {
    for (const theme of ["light", "dark"] as const) {
      const critical = block(criticalCSS, theme === "light" ? LIGHT : DARK);
      const names = [...critical.matchAll(/--([\w-]+):/g)].map((m) => m[1]!);
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) {
        expect(declared(critical, name)).toBe(declared(THEME[theme], name) ?? declared(THEME.light, name));
      }
    }
  });

  it("keeps the semantic-* literals equal to gain and loss", () => {
    for (const theme of ["light", "dark"] as const) {
      const gain = tripletToHex(MEANING_TOKENS.find((t) => t.name === "gain")![theme]);
      const loss = tripletToHex(MEANING_TOKENS.find((t) => t.name === "loss")![theme]);
      expect(declared(THEME[theme], "semantic-green")).toBe(gain);
      expect(declared(THEME[theme], "semantic-green-text")).toBe(gain);
      expect(declared(THEME[theme], "semantic-red")).toBe(loss);
      expect(declared(THEME[theme], "semantic-red-text")).toBe(loss);
    }
  });

  it("keeps the share card's literal series colours equal to the dark chart tokens", () => {
    const series = CHART_TOKENS.filter((t) => /^chart-\d$/.test(t.name)).map((t) => tripletToHex(t.dark));
    expect([...SERIES_HEX_DARK]).toEqual(series);
  });
});

describe("the names only the uplift uses", () => {
  // Every token the uplift adds to classic's names is declared under the
  // attribute, at zero specificity (the token blocks above still win), so
  // without the attribute none of them exists and classic's :root and .dark,
  // main's own, gain nothing.
  const CLASSIC_LIGHT = block(CSS, ":root {");
  const CLASSIC_DARK = block(CSS, ".dark {");
  const EXTRA_LIGHT = block(CSS, ':where([data-ui="uplift"]) {');
  const EXTRA_DARK = block(CSS, ':where([data-ui="uplift"]).dark,\n  :where([data-ui="uplift"]) .dark {');

  it("leaves classic's :root and .dark as the only unscoped blocks", () => {
    expect(CSS.match(/^\s*:root\s*\{/gm)).toHaveLength(1);
    expect(CSS.match(/^\s*\.dark\s*\{/gm)).toHaveLength(1);
  });

  it.each(ALL_TOKENS.map((token) => [token.name, token] as const))(
    "--%s is classic's own, or is declared under the attribute with the uplift's value",
    (_name, token) => {
      if (declared(CLASSIC_LIGHT, token.name) !== null) {
        expect(declared(CLASSIC_DARK, token.name)).not.toBeNull();
        return;
      }
      expect(declared(EXTRA_LIGHT, token.name)).toBe(token.light);
      expect(declared(EXTRA_DARK, token.name)).toBe(token.dark);
    },
  );
});
