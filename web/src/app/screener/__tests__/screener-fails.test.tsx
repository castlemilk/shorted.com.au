import { fireEvent, render, screen } from "@testing-library/react";
import { ScreenerPageClient } from "../screener-page-client";
import { screenStocks } from "~/app/actions/screenStocks";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("~/app/actions/screenStocks", () => ({ screenStocks: jest.fn() }));
jest.mock("~/@/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ attemptUse: () => true, blockedGate: null, usage: { used: 0, limit: 0 }, dismissGate: jest.fn() }),
}));

// Radix's menu does not load in jest here, and none is opened.
jest.mock("~/@/components/ui/dropdown-menu", () => {
  const Nothing = () => null;
  return { DropdownMenu: Nothing, DropdownMenuContent: Nothing, DropdownMenuItem: Nothing, DropdownMenuTrigger: Nothing };
});

const ask = jest.mocked(screenStocks);

it("says that the stocks did not load, not that none match, and asks again", async () => {
  ask.mockResolvedValueOnce(undefined);
  render(<ScreenerPageClient />);
  fireEvent.click(screen.getByRole("button", { name: "Search" }));

  expect(await screen.findByText("The stocks did not load.")).toBeInTheDocument();
  expect(screen.queryByText(/stocks found/)).toBeNull();

  ask.mockResolvedValueOnce({ stocks: [], totalCount: 0 } as never);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText(/No stocks match your filters/)).toBeInTheDocument();
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask.mock.calls[1]).toEqual(ask.mock.calls[0]);
});
