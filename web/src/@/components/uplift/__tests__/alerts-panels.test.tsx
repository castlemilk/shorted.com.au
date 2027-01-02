import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

let mockPremium = true;
let mockMonitors: unknown[] = [];
const monitor = {
  id: "m1",
  scope: "stock",
  target: "BHP",
  condition: "short-interest-above",
  threshold: 5,
  cadence: "Daily",
  status: "active",
  createdAt: null,
  lastEventReportDate: null,
  lastDeliveryState: null,
  lastEventAt: null,
};
const mockDelete = jest.fn();
jest.mock("~/app/actions/alerts", () => ({
  createAlertMonitor: () => {
    mockMonitors = [monitor];
    return Promise.resolve({ ok: true, emailDeliverable: true, monitor });
  },
  listAlertMonitors: () =>
    Promise.resolve({ ok: true, monitors: mockMonitors, checkedThroughReportDate: null }),
  listAlertEvents: () => Promise.resolve({ ok: true, events: [] }),
  deleteAlertMonitor: (id: string) => mockDelete(id) as unknown,
  setAlertMonitorStatus: jest.fn(),
}));
jest.mock("next-auth/react", () => ({
  useSession: () => ({
    data: { user: { id: "u1", email: "a@example.com", emailVerified: true } },
    status: "authenticated",
  }),
}));
jest.mock("next/navigation", () => ({ usePathname: () => "/alerts" }));
jest.mock("~/@/hooks/use-subscription", () => ({
  useSubscription: () => ({ isPremium: mockPremium, isLoading: false }),
}));
jest.mock("~/@/hooks/use-pricing-context", () => ({
  usePricingContext: () => ({ annualAvailable: { premium: false }, loaded: true }),
}));
jest.mock("../search/data", () => ({
  ...jest.requireActual<typeof import("../search/data")>("../search/data"),
  findStocks: () => Promise.resolve([{ productCode: "BHP", name: "BHP Group", percentageShorted: 0.42 }]),
}));
jest.mock("~/@/components/pulse/digest-subscribe-strip", () => ({ DigestSubscribeStrip: () => null }));
jest.mock("next/dynamic", () => (load: () => Promise<unknown>) => {
  const { MonitorList } = jest.requireActual<typeof import("../alerts/monitor-list")>(
    "../alerts/monitor-list",
  );
  return load.toString().includes("MonitorList") ? MonitorList : () => null;
});

import { AlertsPanels } from "../alerts/alerts-panels";

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AlertsPanels industryNames={[]} />
    </QueryClientProvider>,
  );

async function saveThenDelete() {
  open();
  fireEvent.change(screen.getByLabelText("Stock"), { target: { value: "bhp group" } });
  fireEvent.click(await screen.findByRole("option", { name: /BHP Group/ }));
  fireEvent.click(screen.getByRole("button", { name: "Save alert" }));
  expect(await screen.findByText("Stock alert saved")).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: /^Delete .*BHP$/ }));
  fireEvent.click(screen.getByRole("button", { name: "Delete alert" }));
  await waitFor(() => expect(mockDelete).toHaveBeenCalledWith("m1"));
}

beforeEach(() => {
  mockPremium = true;
  mockMonitors = [];
});

test("the locked page names its feature in the plural", () => {
  mockPremium = false;
  const { container } = open();
  expect(container).toHaveTextContent("Alerts are included on the Premium plan");
});

test("deleting the alert just saved takes the word that it is saved with it", async () => {
  mockDelete.mockResolvedValue({ ok: true });
  await saveThenDelete();
  await waitFor(() => expect(screen.queryByText("Stock alert saved")).toBeNull());
});

test("a delete that failed leaves it", async () => {
  mockDelete.mockResolvedValue({ ok: false, error: "Could not delete the monitor." });
  await saveThenDelete();
  expect(await screen.findByText("Could not delete the monitor.")).toBeInTheDocument();
  expect(screen.getByText("Stock alert saved")).toBeInTheDocument();
});
