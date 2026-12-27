import "@testing-library/jest-dom";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import postcss, { type AtRule } from "postcss";
import { FigureStrip } from "../figure-strip";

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

const boe = { label: "Most shorted", value: "17.42", unit: "%", stock: { code: "BOE", name: "Boss Energy" }, href: "/shorts/BOE" };

test("a figure about a company shows its logo, code and name, and is one link to it", () => {
  render(<FigureStrip label="In figures" items={[{ ...boe, trend: [15, 16, 17.42] }]} />);
  const link = screen.getByRole("link");
  expect(link).toHaveAttribute("href", "/shorts/BOE");
  // The line is for the eye: the link's name stays short.
  expect(link).toHaveAccessibleName("Most shorted 17.42 % BOE Boss Energy");
  expect(link.querySelector(".sh-fig-who img")).toHaveAttribute("src", expect.stringContaining("BOE"));
  expect(link.querySelector(".sh-fig-trend svg")).toBeInTheDocument();
});

test("words about a company stand under its name", () => {
  render(<FigureStrip label="In figures" items={[{ ...boe, sub: "To 17.42% short" }]} />);
  const [first, second] = Array.from(document.querySelectorAll(".sh-fig-name > span"));
  expect(first).toHaveTextContent("BOE Boss Energy");
  expect(second).toHaveTextContent("To 17.42% short");
});

test("a count shows the logos of the first four it counts, and no figure without a trend draws one", () => {
  render(
    <FigureStrip
      label="In figures"
      items={[{ label: "Above 10% short", value: "6", sub: "Of the top 100", logos: ["A", "B", "C", "D", "E", "F"] }]}
    />,
  );
  expect(document.querySelectorAll(".sh-fig-logos .sh-slogo")).toHaveLength(4);
  expect(document.querySelector(".sh-fig-trend")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

test("a company in one of three tiles gives the row two columns on a phone", () => {
  render(<FigureStrip label="In figures" items={[boe, { label: "b", value: "1" }, { label: "c", value: "2" }]} />);
  expect(screen.getByRole("region")).toHaveAttribute("data-long");
});
