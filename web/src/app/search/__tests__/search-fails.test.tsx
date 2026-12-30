import { render, screen } from "@testing-library/react";
import { searchStocks } from "../search-stocks";
import SearchPage from "../page";
import NewSearchPage from "../../uplift/(pages)/search/page";

jest.mock("~/styles/uplift/reading.css", () => ({}));
jest.mock("../search-stocks", () => ({ searchStocks: jest.fn() }));
jest.mock("~/@/components/layouts/dashboard-layout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const pages = [
  ["today's look", SearchPage],
  ["the new look", NewSearchPage],
] as const;

describe.each(pages)("/search in %s", (_look, Page) => {
  const show = async () =>
    render(await Page({ searchParams: Promise.resolve({ q: "BHP & co" }) }));

  test("a search that failed is not a search without matches", async () => {
    jest.mocked(searchStocks).mockResolvedValue(null);
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("The search did not answer.");
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute(
      "href",
      "/search?q=BHP%20%26%20co",
    );
    expect(screen.queryByText(/No stocks matched|0 matches/)).toBeNull();
  });

  test("a search without matches says so", async () => {
    jest.mocked(searchStocks).mockResolvedValue([]);
    await show();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/No stocks matched/)).toBeInTheDocument();
  });
});
