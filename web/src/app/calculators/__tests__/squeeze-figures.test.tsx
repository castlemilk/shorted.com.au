import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { fetchStockClient } from "~/app/actions/client/getStockDetails";
import { getHistoricalData } from "~/@/lib/stock-data-service";
import { CalculatorsClient } from "../calculators-client";
import { loadSqueezeFigures } from "../squeeze-figures";

/**
 * Entering a stock in the squeeze calculator changed only the name on the answer: the shares,
 * price and volume stayed those of the example, so every stock had the same days to cover.
 */

let query = "";
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(query) }));
jest.mock("~/app/actions/client/getStockDetails", () => ({ fetchStockClient: jest.fn() }));
jest.mock("~/@/lib/stock-data-service", () => ({ getHistoricalData: jest.fn() }));
jest.mock("~/@/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    attemptUse: () => true,
    usage: { feature: "calculator_ticker", used: 0, limit: 3, remaining: 3 },
    tier: "anonymous",
    blockedGate: null,
    dismissGate: () => undefined,
  }),
}));
jest.mock("~/@/components/funnel/funnel-gate-prompt", () => ({
  FunnelGatePrompt: () => null,
  UsageMeterPill: () => null,
}));

const stock = { reportedShortPositions: 123_456_789, percentageShorted: 7.654 };
const days = Array.from({ length: 30 }, (_, i) => ({
  date: `2026-12-${String(i + 1).padStart(2, "0")}`,
  open: 1,
  high: 1,
  low: 1,
  close: i === 29 ? 42.5 : 40,
  // The first ten days are outside the 20-day average.
  volume: i < 10 ? 900_000_000 : 5_000_000,
}));

const answers = (code: string) => {
  (fetchStockClient as jest.Mock).mockImplementation(async (asked: string) => {
    if (asked !== code) throw new Error("not found");
    return stock;
  });
  (getHistoricalData as jest.Mock).mockResolvedValue([...days].reverse());
};

const enter = async (code: string) => {
  const field = screen.getByLabelText("ASX Ticker");
  fireEvent.change(field, { target: { value: code } });
  await act(async () => {
    fireEvent.blur(field);
  });
};
const shares = () => screen.getByLabelText<HTMLInputElement>("Shares Short (M)").value;

beforeEach(() => {
  query = "";
  jest.clearAllMocks();
});

it("reads a stock's position, last price and 20-day volume", async () => {
  answers("PLS");
  await expect(loadSqueezeFigures("PLS")).resolves.toEqual({
    sharesM: 123.5,
    volumeM: 5,
    price: 42.5,
    shortPct: 7.654,
    asOf: "2026-12-30",
  });
});

it("fills the fields with the entered stock's own figures", async () => {
  answers("PLS");
  render(<CalculatorsClient rbaRatePct={4} rbaAsOf={null} />);
  expect(screen.getByText(/an example, not ASX’s own/)).toBeInTheDocument();

  await enter("PLS");

  await waitFor(() => expect(shares()).toBe("123.5"));
  expect(screen.getByLabelText("Share Price (A$)")).toHaveValue(42.5);
  expect(screen.getByLabelText("20d Avg Volume (M/day)")).toHaveValue(5);
  expect(screen.getByText(/to 30 Dec 2026/)).toBeInTheDocument();
});

it("keeps typed figures when the code did not change", async () => {
  answers("PLS");
  query = "code=PLS";
  render(<CalculatorsClient rbaRatePct={4} rbaAsOf={null} />);
  await waitFor(() => expect(shares()).toBe("123.5"));

  fireEvent.change(screen.getByLabelText("Shares Short (M)"), { target: { value: "50" } });
  await enter("PLS");

  expect(shares()).toBe("50");
  expect(fetchStockClient).toHaveBeenCalledTimes(1);
});

it("says so when a stock's figures do not load, and tries again", async () => {
  answers("PLS");
  render(<CalculatorsClient rbaRatePct={4} rbaAsOf={null} />);
  await enter("BHP");
  expect(await screen.findByText(/BHP’s figures did not load/)).toBeInTheDocument();
  expect(shares()).toBe("80");

  answers("BHP");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(shares()).toBe("123.5"));
});
