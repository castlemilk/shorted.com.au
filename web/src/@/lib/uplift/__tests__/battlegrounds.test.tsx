import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Battlegrounds } from "~/@/components/uplift/stocks/battlegrounds";
import { getScoreboardClient } from "~/app/actions/client/getScoreboardClient";
import type { BattlegroundRow } from "~/app/battlegrounds/types";

jest.mock("~/app/actions/client/getBattlegroundsClient", () => ({ getBattlegroundsClient: jest.fn() }));
jest.mock("~/app/actions/client/getScoreboardClient", () => ({ getScoreboardClient: jest.fn() }));

const row: BattlegroundRow = {
  stockCode: "ABC",
  companyName: "Example",
  industry: "Materials",
  logoUrl: "",
  shortPct: 12,
  shortPctChange4w: 1.5,
  latestPrice: 2,
  priceChange1m: 4,
  daysToCover: 0,
  squeezeScore: 71.2,
  divergenceScore: 40,
  marketCap: 1,
};
const draw = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Battlegrounds initialRows={[row]} initialTotal={30} />
    </QueryClientProvider>,
  );

it("shows the server's rows at once, and how many more there are", () => {
  draw();
  expect(screen.getByRole("tab", { name: "Squeeze radar" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("rowheader", { name: /ABC/ })).toBeInTheDocument();
  expect(screen.getByText("71.2")).toBeInTheDocument();
  expect(screen.getByText(/first 1 of 30 matching/)).toBeInTheDocument();
});

it("says what the price did after a peak, and never who was right", async () => {
  const campaign = {
    companyName: "Example",
    industry: "",
    logoUrl: "",
    peakDate: "2025-03-04",
    peakShortPct: 9,
    priceAtPeak: 1,
    return3m: 0,
    has3m: true,
    shortsWon3m: false,
    currentShortPct: 1,
    latestPrice: 1,
  };
  jest.mocked(getScoreboardClient).mockResolvedValue({
    campaigns: [
      { ...campaign, stockCode: "LOW", return6m: -4, has6m: true, shortsWon6m: true },
      { ...campaign, stockCode: "UP", return6m: 4, has6m: true, shortsWon6m: false },
      { ...campaign, stockCode: "FLAT", return6m: 0, has6m: false, shortsWon6m: false },
      { ...campaign, stockCode: "NEW", has3m: false, has6m: false, return6m: 0, shortsWon6m: false },
    ],
    totalCount: 4,
    campaignsTotal: 4,
    shortsWinRate3m: 50,
    shortsWinRate6m: 50,
  } as never);
  draw();
  await userEvent.click(screen.getByRole("tab", { name: "Scoreboard" }));
  const outcomeOf = async (code: string) =>
    within((await screen.findByRole("rowheader", { name: new RegExp(code) })).closest("tr")!);
  expect((await outcomeOf("LOW")).getByText("Price lower")).toBeInTheDocument();
  expect((await outcomeOf("UP")).getByText("Price higher")).toBeInTheDocument();
  expect((await outcomeOf("FLAT")).getByText("Price unchanged")).toBeInTheDocument();
  expect((await outcomeOf("NEW")).queryByText(/^Price/)).toBeNull();
  expect(document.body.textContent).not.toMatch(/shorts (won|were right)/i);
});
