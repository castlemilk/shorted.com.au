import { render, screen } from "@testing-library/react";
import { StockSearchResultItem } from "../stock-search-result-item";

jest.mock("@/hooks/use-sparkline-data", () => ({
  useSparklineData: () => ({ data: [], loading: false, isPositive: true }),
}));

const stock = { product_code: "GEAR", name: "Geared Fund", percentage_shorted: 1.2, industry: "" };

// The live search showed a stray 0 beside a fund with no market value.
test("a stock without a market value shows no 0 in its place", () => {
  const { rerender } = render(
    <StockSearchResultItem stock={{ ...stock, marketCap: 0 } as never} onClick={jest.fn()} />,
  );
  expect(screen.queryByText("0")).not.toBeInTheDocument();
  expect(screen.queryByText("MCap:")).not.toBeInTheDocument();
  rerender(<StockSearchResultItem stock={{ ...stock, marketCap: 5e9 } as never} onClick={jest.fn()} />);
  expect(screen.getByText("MCap:")).toBeInTheDocument();
});
