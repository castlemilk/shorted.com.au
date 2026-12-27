import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Claims that were wrong, and words that were the builder's own, on pages of both looks. Read from
 * the source, because most of these pages need the API to draw.
 */
const SRC = join(__dirname, "../../..");
// Line breaks in JSX are spaces on the page.
const read = (path: string) => readFileSync(join(SRC, path), "utf8").replace(/\s+/g, " ");

const GONE: [string, RegExp][] = [
  ["@/components/housing/affordability-panel.tsx", /approaches the viewport/],
  ["@/components/uplift/places/affordability.tsx", /approaches the viewport/],
  ["app/housing/capitals/[slug]/page.tsx", /collector requests/],
  ["app/uplift/(pages)/housing/capitals/[slug]/page.tsx", /collector requests/],
  ["app/authors/page.tsx", /E-E-A-T transparency|Quality Rater/],
  ["app/authors/[slug]/page.tsx", /E-E-A-T transparency|Quality Rater/],
  ["app/docs/llm-context/page.tsx", /T\+2|real-time|href="\/docs"/],
  ["app/uplift/(pages)/docs/llm-context/page.tsx", /T\+2|real-time|href="\/docs"/],
  ["app/welcome/page.tsx", /free account is active|account ready/i],
  ["@/components/uplift/accounts/welcome.tsx", /free account is active|account ready/i],
];

test.each(GONE)("%s does not say %s", (path, words) => {
  expect(read(path)).not.toMatch(words);
});

test.each(["app/docs/llm-context/page.tsx", "app/uplift/(pages)/docs/llm-context/page.tsx"])(
  "%s gives ASIC's own delay",
  (path) => {
    expect(read(path)).toContain("four trading days later (T+4)");
  },
);
