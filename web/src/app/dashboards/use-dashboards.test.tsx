import { act, renderHook, waitFor } from "@testing-library/react";
import { WidgetType } from "~/@/types/dashboard";
import { useDashboards } from "./use-dashboards";

const mockSession = { data: { user: { id: "u1" } }, status: "authenticated" };
jest.mock("next-auth/react", () => ({ useSession: () => mockSession }));
jest.mock("uuid", () => ({ v4: () => "new" }));
jest.mock("~/@/lib/dashboard-service", () => ({
  dashboardService: { getUserDashboards: () => Promise.resolve([]), saveDashboard: () => Promise.resolve() },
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
