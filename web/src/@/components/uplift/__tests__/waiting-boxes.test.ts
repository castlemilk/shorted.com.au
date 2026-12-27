import { readFileSync } from "node:fs";
import postcss from "postcss";

// The chart page of the new look was blank until its figures came: the chart's waiting box is
// `bg-muted/40`, 1 or 2 steps of colour from the page.
test("a waiting box of the current site shows on the new look's page", () => {
  const embed = readFileSync("src/@/components/charts/StockChartEmbed.tsx", "utf8");
  expect(embed).toMatch(/animate-pulse[^"]*bg-muted\/40/);
  let colour: string | undefined;
  postcss.parse(readFileSync("src/styles/uplift/base.css", "utf8")).walkRules((rule) => {
    if (rule.selector !== '.sh-root .animate-pulse[class*="bg-muted/"]') return;
    rule.walkDecls("background-color", (decl) => void (colour = decl.value));
  });
  expect(colour).toContain("var(--ink) 8%");
});
