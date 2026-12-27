import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Portfolio } from "../ideas/portfolio";
import { PortfolioFigures } from "../ideas/portfolio-parts";

const mockRead = jest.fn();
const mockSession = { user: { id: "u1" } };
jest.mock("next-auth/react", () => ({
  useSession: () => ({ data: mockSession, status: "authenticated" }),
}));
jest.mock("~/app/actions/getPortfolio", () => ({
  getPortfolioData: () => mockRead() as unknown,
}));
jest.mock("~/@/lib/portfolio-service", () => ({ portfolioService: {} }));
jest.mock("~/@/lib/stock-data-service", () => ({ getMultipleStockQuotes: jest.fn() }));

/** getPortfolioData answers null when the read failed, and an empty list when nothing is held. */
describe("the portfolio before there is anything in it", () => {
  test("holdings that could not be read are never shown as an empty portfolio", async () => {
    mockRead.mockResolvedValue(null);
    render(<Portfolio />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your portfolio did not load");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText("Your portfolio is empty")).not.toBeInTheDocument();
  });

  test("an empty portfolio offers the first stock", async () => {
    mockRead.mockResolvedValue({ holdings: [] });
    render(<Portfolio />);
    expect(await screen.findByText("Your portfolio is empty")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("closing the form for a new holding gives the keyboard back to what opened it", async () => {
    mockRead.mockResolvedValue({ holdings: [] });
    render(<Portfolio />);
    const first = await screen.findByRole("button", { name: "Add your first stock" });
    await userEvent.click(first);
    await screen.findByRole("dialog", {}, { timeout: 5000 });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(first).toHaveFocus());
  });
});

test("totals with no price behind them are unknown, not $0", () => {
  const nil = { totalValue: 0, totalCost: 0, totalGainLoss: 0, totalGainLossPercent: 0 };
  const holdings = [{ symbol: "BHP", shares: 10, averagePrice: 40 }];
  const data = { holdings, ...nil, topPerformer: null, worstPerformer: null };
  render(<PortfolioFigures holdings={holdings} data={data} priced={0} loading={false} />);
  expect(screen.getAllByText("–")).toHaveLength(2);
  expect(screen.getAllByText("Market data unavailable")).toHaveLength(2);
  expect(screen.queryByText("$0")).not.toBeInTheDocument();
});
