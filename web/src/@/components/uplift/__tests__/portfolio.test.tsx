import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { Portfolio } from "../ideas/portfolio";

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
});
