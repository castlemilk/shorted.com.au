import "@testing-library/jest-dom";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import postcss, { type AtRule } from "postcss";
import { FigureStrip } from "../primitives";

const strip = (values: (string | number)[]) => {
  render(<FigureStrip label="Top three" items={values.map((value, i) => ({ label: `${i + 1}`, value }))} />);
  return screen.getByRole("region", { name: "Top three" });
};

// Three prices of a million stood side by side on a phone and were cut: "$1,024,5".
test("three figures that a third of a phone cannot hold are marked as long", () => {
  expect(strip(["$1,024,575", "$1,402,184", "$1,633,508"])).toHaveAttribute("data-long");
});

test("three short figures stay side by side", () => {
  expect(strip([100, "48.7%", "-3.5%"])).not.toHaveAttribute("data-long");
});

test("on a phone long figures go two to a row, the last on its own line", () => {
  const found: Record<string, string> = {};
  postcss.parse(readFileSync("src/styles/uplift/base.css", "utf8")).walkRules(/data-long/, (rule) => {
    expect((rule.parent as AtRule).params).toBe("(max-width: 640px)");
    rule.walkDecls((decl) => {
      found[decl.prop] = decl.value;
    });
  });
  expect(found).toEqual({
    "grid-template-columns": "repeat(2, minmax(0, 1fr))",
    "grid-column": "1 / -1",
  });
});
