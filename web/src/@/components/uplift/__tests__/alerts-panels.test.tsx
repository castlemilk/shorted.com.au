import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { upliftAlertEvents, upliftAlertHistory, upliftAlertMonitors } from "~/@/mocks/fixtures/uplift-alerts";
import type { CreateAlertMonitorInput } from "~/app/actions/alerts";

type User = { id: string; email: string; emailVerified: boolean } | null;
let mockUser: User;
let mockPremium: boolean;
let mockMonitors: unknown;
const mockCreate = jest.fn();
const mockDelete = jest.fn();
const mockStatus = jest.fn();
const mockLevel = jest.fn();
const mockHistory = jest.fn();
const mockStocks = jest.fn();

jest.mock("~/app/actions/alerts", () => ({
  createAlertMonitor: (input: unknown) => mockCreate(input) as unknown,
  listAlertMonitors: () => Promise.resolve(mockMonitors),
  listAlertEvents: () => Promise.resolve({ ok: true, events: upliftAlertEvents, totalCount: 2 }),
  deleteAlertMonitor: (id: string) => mockDelete(id) as unknown,
  setAlertMonitorLevel: (...given: unknown[]) => mockLevel(...given) as unknown,
  setAlertMonitorStatus: (...given: unknown[]) => mockStatus(...given) as unknown,
}));
jest.mock("~/app/actions/favourites", () => ({ listFavourites: () => Promise.resolve([]), setFavourite: jest.fn() }));
jest.mock("next-auth/react", () => ({
  useSession: () => ({
    data: mockUser ? { user: mockUser } : null,
    status: mockUser ? "authenticated" : "unauthenticated",
  }),
}));
jest.mock("next/navigation", () => ({ usePathname: () => "/alerts" }));
jest.mock("~/@/hooks/use-subscription", () => ({
  useSubscription: () => ({ isPremium: mockPremium, isLoading: false, failed: false }),
}));
jest.mock("~/@/hooks/use-pricing-context", () => ({
  usePricingContext: () => ({ annualAvailable: { premium: true }, loaded: true }),
}));
jest.mock("~/@/lib/client-api", () => ({ fetchStockDataClient: (code: string) => mockHistory(code) as unknown }));
jest.mock("../search/data", () => ({
  ...jest.requireActual<typeof import("../search/data")>("../search/data"),
  findStocks: (term: string) => mockStocks(term) as unknown,
}));
jest.mock("~/@/components/pulse/digest-subscribe-strip", () => ({ DigestSubscribeStrip: () => null }));
// The parts that come later are here at once. They are read when drawn, after the other mocks.
jest.mock("next/dynamic", () => (load: () => Promise<unknown>) => {
  const from = load.toString();
  return function Later(props: Record<string, unknown>) {
    if (from.includes("email-verification")) return <p>The way to confirm</p>;
    const Part = from.includes("alert-mine")
      ? jest.requireActual<Record<string, React.ComponentType<Record<string, unknown>>>>("../alerts/alert-mine").Mine!
      : jest.requireActual<Record<string, React.ComponentType<Record<string, unknown>>>>("../alerts/alert-set-up").SetUp!;
    return <Part {...props} />;
  };
});

import { AlertsPanels } from "../alerts/alerts-panels";

const LYC = { productCode: "LYC", name: "LYNAS RARE EARTHS LIMITED", percentageShorted: 16.9, industry: "Materials" };

function open(search = "") {
  window.history.replaceState(null, "", `/alerts${search}`);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AlertsPanels
        industryNames={["Energy", "Materials"]}
        most={[{ scope: "stock", target: "LYC", name: "Lynas Rare Earths", pct: 16.9 }]}
      />
    </QueryClientProvider>,
  );
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const choice = (name: string | RegExp) => screen.getByRole("switch", { name });
const asked = () => mockCreate.mock.calls.map(([input]) => input as CreateAlertMonitorInput);

beforeEach(() => {
  mockUser = { id: "u1", email: "a@example.com", emailVerified: true };
  mockPremium = true;
  mockMonitors = { ok: true, monitors: [], checkedThroughReportDate: "2026-12-11" };
  let id = 0;
  mockCreate.mockReset().mockImplementation((input: CreateAlertMonitorInput) =>
    Promise.resolve({ ok: true, emailDeliverable: true, monitor: { ...input, id: `new${(id += 1)}`, threshold: null, createdAt: null } }),
  );
  mockDelete.mockReset().mockResolvedValue({ ok: true });
  mockStatus.mockReset();
  mockLevel.mockReset();
  mockHistory.mockReset().mockImplementation((code: string) => Promise.resolve(upliftAlertHistory(code)));
  mockStocks.mockReset().mockResolvedValue([LYC]);
});

describe("choosing what to watch", () => {
  it("finds a company as it is typed, and Enter takes it", async () => {
    open();
    const field = screen.getByRole("combobox");
    fireEvent.change(field, { target: { value: "lynas" } });
    expect(await screen.findByRole("option", { name: /Lynas Rare Earths/ })).toHaveTextContent("16.90%");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Alerts for");
    expect(await screen.findByText("16.90% sold short on 11 December")).toBeInTheDocument();
  });

  it("finds an industry, which has no one level", async () => {
    mockStocks.mockResolvedValue([]);
    open();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "ener" } });
    fireEvent.click(await screen.findByRole("option", { name: /Every company in the industry/ }));
    expect(screen.queryByRole("slider")).toBeNull();
    expect(choice("A company enters its ten most shorted")).toBeChecked();
    fireEvent.click(button("Turn on this alert"));
    await screen.findByText("One alert is on for Energy.");
    expect(asked()).toEqual([
      { scope: "industry", target: "Energy", condition: "new-top-ten-entry", threshold: undefined, cadence: "Daily" },
    ]);
  });

  it("takes a code typed in full when the search is down", async () => {
    mockStocks.mockRejectedValue(new Error("down"));
    open();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "bhp" } });
    fireEvent.click(await screen.findByRole("option", { name: /BHP/ }));
    expect(button("Change company")).toBeInTheDocument();
  });

  it("says when nothing matches", async () => {
    mockStocks.mockResolvedValue([]);
    open();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "qantas frequent" } });
    expect(await screen.findByText("Nothing matches “qantas frequent”.")).toBeInTheDocument();
  });

  it("starts from the address, with its own number for the rule it names", async () => {
    open("?stock=LYC&condition=short-interest-rises&threshold=1");
    expect(await screen.findByText("Lynas Rare Earths", { selector: ".sh-al-name" })).toBeInTheDocument();
    expect(choice("It jumps 1 point in one report")).toBeChecked();
    expect(choice("A director buys or sells")).not.toBeChecked();
    expect(choice(/goes above/)).not.toBeChecked();
  });
});

describe("the level", () => {
  const pick = async () => {
    open();
    fireEvent.click(button(/Lynas Rare Earths/));
    return screen.findByRole("slider");
  };

  it("starts clear of where the stock is, and says what it means", async () => {
    const slider = await pick();
    expect(slider).toHaveAttribute("aria-valuenow", "18");
    // The level that is set stands in the place of the figure it would cover.
    expect(screen.getByText("14%")).toBeInTheDocument();
    expect(screen.getAllByText("18%")).toHaveLength(1);
    expect(screen.getByText("It hasn’t been this high since September. It’s 1.10 points away.")).toBeInTheDocument();
    fireEvent.click(button("Lower"));
    fireEvent.keyDown(slider, { key: "PageDown" });
    expect(slider).toHaveAttribute("aria-valuenow", "15.5");
    expect(screen.getByText(/already above 15.5%.*as it did on 25 Nov/)).toBeInTheDocument();
  });

  it("keeps the exact one that a link asked for, and moves by halves from there", async () => {
    open("?stock=LYC&threshold=17.1");
    expect(await screen.findByRole("slider")).toHaveAttribute("aria-valuenow", "17.1");
    fireEvent.click(button("Higher"));
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "17.5");
  });

  it("is saved as it stands, with the director's trades beside it", async () => {
    await pick();
    fireEvent.click(button("Once a week"));
    fireEvent.click(button("Turn on 2 alerts"));
    expect(await screen.findByText("Two alerts are on for Lynas Rare Earths.")).toBeInTheDocument();
    expect(asked()).toMatchObject([
      { target: "LYC", condition: "short-interest-above", threshold: "18", cadence: "Weekly" },
      { target: "LYC", condition: "director-trade", threshold: undefined, cadence: "Weekly" },
    ]);
  });

  it("can still be set when the chart did not load", async () => {
    mockHistory.mockRejectedValue(new Error("down"));
    open();
    fireEvent.click(button(/Lynas Rare Earths/));
    expect(await screen.findByText("The chart didn’t load.")).toBeInTheDocument();
    fireEvent.click(button("Higher"));
    expect(button("Turn on 2 alerts")).toBeEnabled();
  });

  it("is left out for a company that nobody has sold short", async () => {
    mockStocks.mockResolvedValue([{ productCode: "EXA", name: "Example Limited" }]);
    open("?stock=EXA");
    expect(await screen.findByText(/has no short position, so there’s no level to set yet/)).toBeInTheDocument();
    fireEvent.click(button("Turn on this alert"));
    await waitFor(() => expect(asked()).toMatchObject([{ condition: "director-trade" }]));
  });
});

describe("turning them on", () => {
  const start = async () => {
    open("?stock=LYC&with=short-interest-above:18,director-trade,cash-runway-below");
    await screen.findByRole("slider");
  };

  it("asks again only for the one that did not save", async () => {
    await start();
    mockCreate.mockImplementationOnce(mockCreate.getMockImplementation()!);
    mockCreate.mockImplementationOnce(() => Promise.resolve({ ok: false, error: "Could not save the monitor. Try again shortly." }));
    fireEvent.click(button("Turn on 3 alerts"));
    expect(await screen.findByText(/Two alerts are on for/)).toBeInTheDocument();
    fireEvent.click(button("Try that one again"));
    expect(await screen.findByText(/^Three alerts are on for/)).toBeInTheDocument();
    expect(asked().map(({ condition }) => condition)).toEqual([
      "short-interest-above",
      "director-trade",
      "cash-runway-below",
      "director-trade",
    ]);
  });

  it("keeps the choices when nothing saved, and says why", async () => {
    await start();
    mockCreate.mockRejectedValue(new Error("offline"));
    fireEvent.click(button("Turn on 3 alerts"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing has changed");
    expect(choice("Cash is running low")).toBeChecked();
    expect(button("Try again")).toBeEnabled();
  });

  it("stops at the most that an account can have", async () => {
    await start();
    mockCreate.mockResolvedValue({ ok: false, error: "Too many", reason: "limit" });
    fireEvent.click(button("Turn on 3 alerts"));
    expect(await screen.findByText("That’s all 50 alerts.")).toBeInTheDocument();
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it("can be undone, and gives the choices back", async () => {
    await start();
    fireEvent.click(button("Turn on 3 alerts"));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(button("Turn on 3 alerts")).toBeInTheDocument());
    expect(mockDelete.mock.calls.flat()).toEqual(["new1", "new2", "new3"]);
  });

  it("does not offer what is on already", async () => {
    mockMonitors = {
      ok: true,
      monitors: [{ ...upliftAlertMonitors[1]!, target: "LYC" }],
      checkedThroughReportDate: null,
    };
    await start();
    expect(await screen.findByText("On already")).toBeInTheDocument();
    expect(button("Turn on 2 alerts")).toBeEnabled();
  });
});

describe("who can turn them on", () => {
  it("lets a visitor set everything, and keeps it through the sign-in", async () => {
    mockUser = null;
    open("?stock=LYC");
    await screen.findByRole("slider");
    fireEvent.click(button("Higher"));
    expect(screen.getByRole("link", { name: "Sign in to turn them on" })).toHaveAttribute(
      "href",
      `/signin?callbackUrl=${encodeURIComponent("/alerts?stock=LYC&with=short-interest-above:18.5,director-trade")}`,
    );
    expect(screen.queryByText("Your alerts")).toBeNull();
  });

  it("offers Premium to a free account, and comes back to the same choices", async () => {
    mockPremium = false;
    const pay = jest.fn(() => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }));
    global.fetch = pay as unknown as typeof fetch;
    open("?stock=LYC");
    expect(await screen.findByText("Alerts come with Premium.")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(button(/^Get Premium, \$\d+ a year$/));
      await Promise.resolve();
    });
    const [, request] = pay.mock.calls[0] as unknown as [string, { body: string }];
    expect(JSON.parse(request.body)).toMatchObject({
      tier: "premium",
      interval: "year",
      returnUrl: "/alerts?stock=LYC&with=short-interest-above:18,director-trade",
    });
  });

  it("says what an unconfirmed address stops", async () => {
    mockUser = { ...mockUser!, emailVerified: false };
    open("?verify=1");
    expect(screen.getByText("We can’t email you yet.")).toBeInTheDocument();
    expect(screen.getByText("The way to confirm")).toBeInTheDocument();
    await screen.findByText("None yet.", { selector: "#your-alerts b" });
  });
});

describe("the alerts that are there", () => {
  const list = async () => {
    mockMonitors = { ok: true, monitors: upliftAlertMonitors, checkedThroughReportDate: "2026-12-11" };
    mockStocks.mockResolvedValue([]);
    open();
    await screen.findByText("3 of 50");
  };

  it("are grouped by what they watch, with the emails they sent", async () => {
    await list();
    const mine = within(document.getElementById("your-alerts")!);
    expect(mine.getAllByRole("heading", { level: 3 }).map((one) => one.textContent)).toEqual(["WTC", "NXT", "Energy"]);
    expect(mine.getByText("Last email 7 Dec")).toBeInTheDocument();
    expect(await screen.findByText("WiseTech Global went above 15%")).toBeInTheDocument();
    expect(screen.getByText("To 16.38%, 7 Dec")).toBeInTheDocument();
    expect(screen.getByText(/jumped 4.76 points/)).toBeInTheDocument();
  });

  it("say so in their own row when a switch did not take", async () => {
    await list();
    mockStatus.mockResolvedValue({ ok: false, error: "Could not update the monitor. Try again shortly." });
    fireEvent.click(choice("Energy: A company enters its ten most shorted"));
    expect(await screen.findByText("Still paused. That didn’t save, so try again.")).toBeInTheDocument();
    expect(mockStatus).toHaveBeenCalledWith("m4", "active");
  });

  it("ask before one goes, and keep it when told to", async () => {
    await list();
    fireEvent.click(button("Stop watching WTC: A director buys or sells"));
    expect(button("Keep it")).toHaveFocus();
    fireEvent.click(button("Keep it"));
    expect(mockDelete).not.toHaveBeenCalled();
    fireEvent.click(button("Stop watching WTC: A director buys or sells"));
    fireEvent.click(button("Stop watching"));
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith("m2"));
  });

  it("can be given another level, and say so", async () => {
    await list();
    mockLevel.mockResolvedValue({ ok: true, monitor: { ...upliftAlertMonitors[0]!, threshold: 16 } });
    fireEvent.click(button("Change WTC: Goes above 15%"));
    const slider = await screen.findByRole("slider");
    expect(slider).toHaveAttribute("aria-valuenow", "15");
    expect(button("It’s on 15% now")).toBeDisabled();
    expect(screen.queryByRole("switch", { name: /buys or sells$/, checked: false })).toBeNull();
    fireEvent.click(button("Higher"));
    fireEvent.click(button("Higher"));
    fireEvent.click(button("Save changes"));
    expect(await screen.findByText("You’ll hear when WTC goes above 16%.")).toBeInTheDocument();
    expect(mockLevel).toHaveBeenCalledWith("m1", 16);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("keep their level when the change did not save", async () => {
    await list();
    mockLevel.mockResolvedValue({ ok: false, error: "Could not update the monitor. Try again shortly." });
    fireEvent.click(button("Change WTC: Goes above 15%"));
    await screen.findByRole("slider");
    fireEvent.click(button("Lower"));
    fireEvent.click(button("Save changes"));
    expect(await screen.findByRole("alert")).toHaveTextContent("It still has its old level.");
    fireEvent.click(button("Leave it as it is"));
    expect(screen.getByText("Which company should we watch?")).toBeInTheDocument();
  });

  it("say that they are kept when Premium has ended", async () => {
    mockPremium = false;
    await list();
    expect(screen.getByText("Your 3 alerts are kept, but not sent.")).toBeInTheDocument();
  });

  it("are not said to be gone when they did not load", async () => {
    mockMonitors = { ok: false, error: "Could not load your alerts." };
    open();
    expect(await screen.findByText("We couldn’t show your alerts.")).toBeInTheDocument();
    expect(screen.getByText("They’re still on, and emails still go out.")).toBeInTheDocument();
  });
});
