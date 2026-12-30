import { act, renderHook, waitFor } from "@testing-library/react";
import { WidgetType } from "~/@/types/dashboard";
import { useDashboards } from "./use-dashboards";

const mockSession = { data: { user: { id: "u1" } }, status: "authenticated" };
jest.mock("next-auth/react", () => ({ useSession: () => mockSession }));
let mockIds = 0;
jest.mock("uuid", () => ({ v4: () => `new-${++mockIds}` }));
const mockSaved = jest.fn((_: { id: string; name: string }) => Promise.resolve());
jest.mock("~/@/lib/dashboard-service", () => ({
  dashboardService: { getUserDashboards: () => Promise.resolve([]), saveDashboard: (dashboard: { id: string; name: string }) => mockSaved(dashboard) },
}));

test("a widget added to a full dashboard goes under the others, which stay in place", async () => {
  const { result } = renderHook(() => useDashboards());
  await waitFor(() => expect(result.current.widgets).toHaveLength(2));
  const before = result.current.widgets.map(({ layout }) => layout);
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  const [first, second, added] = result.current.widgets.map(({ layout }) => layout);
  expect([first, second]).toEqual(before);
  expect(added).toMatchObject({ x: 0, y: 14 });
});

test("a second dashboard does not cost a new member the first, which was never saved", async () => {
  mockSaved.mockClear();
  const { result } = renderHook(() => useDashboards());
  await waitFor(() => expect(result.current.ready).toBe(true));
  await act(() => result.current.handleCreateDashboard("Second"));
  expect(mockSaved.mock.calls.map(([{ name }]) => name)).toEqual(["My Dashboard", "Second"]);
  await act(() => result.current.handleCreateDashboard("Third"));
  expect(mockSaved.mock.calls.map(([{ name }]) => name)).toEqual(["My Dashboard", "Second", "Third"]);
});
