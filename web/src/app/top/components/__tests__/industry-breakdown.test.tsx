/**
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { IndustryBreakdown } from "../industry-breakdown";

const row = (productCode: string, latestShortPosition: number) => ({ productCode, name: productCode, latestShortPosition, change: 0, sparkline: [] });

test("counts each stock under its own industry, and only one without any under Other", () => {
  render(
    <IndustryBreakdown
      data={[row("PDN", 15.69), row("BOE", 11.8), row("DRO", 15.04), row("ZZZ", 9)]}
      industryByCode={{ PDN: "Energy", BOE: "Energy", DRO: "Capital Goods" }}
    />,
  );
  expect(screen.getByRole("button", { name: /Energy: 2 stocks/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Capital Goods: 1 stock/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Other: 1 stock/ })).toBeInTheDocument();
});
