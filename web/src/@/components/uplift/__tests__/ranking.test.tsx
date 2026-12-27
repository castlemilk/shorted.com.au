import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { toTopStock } from "~/@/lib/uplift/top-stocks";
import { Ranking } from "../top/ranking";

const point = (day: string, shortPosition: number) => ({ timestamp: `${day}T00:00:00Z`, shortPosition });
const stock = toTopStock(
  { productCode: "BHP", name: "BHP", latestShortPosition: 5, points: [point("2026-12-01", 4), point("2026-12-18", 5)] },
  1,
);

// `is-wide` is what a phone does not show. The chart column carried it, so phones had no charts.
test("the top list keeps its charts, and the change, on a phone", () => {
  render(<Ranking stocks={[stock]} asOf="18 Dec 2026" />);
  const chart = screen.getByRole("img", { name: /BHP short interest/ });
  expect(chart.closest("td")).not.toHaveClass("is-wide");
  expect(screen.getByRole("columnheader", { name: /Trend/ })).not.toHaveClass("is-wide");
  expect(document.querySelector("td:not(.is-wide) .sh-toplist-moved")).toHaveTextContent("1.00 pp");
});
