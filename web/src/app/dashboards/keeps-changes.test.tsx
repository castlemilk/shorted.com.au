import { act, renderHook, waitFor } from "@testing-library/react";
import { useAutoSave } from "~/@/hooks/use-auto-save";
import { type DashboardConfig, WidgetType } from "~/@/types/dashboard";
import { useDashboards } from "./use-dashboards";

const mockSession = { data: { user: { id: "u1" } }, status: "authenticated" };
jest.mock("next-auth/react", () => ({ useSession: () => mockSession }));
let mockId = 0;
jest.mock("uuid", () => ({ v4: () => `new-${++mockId}` }));
let mockDown = false;
const mockStored = new Map<string, DashboardConfig>();
const mockSave = jest.fn((dashboard: DashboardConfig) => {
  mockStored.set(dashboard.id, dashboard);
  return Promise.resolve();
});
jest.mock("~/@/lib/dashboard-service", () => ({
  dashboardService: {
    getUserDashboards: () => mockDown ? Promise.reject(new Error("down")) : Promise.resolve([...mockStored.values()]),
    saveDashboard: (dashboard: DashboardConfig) => mockSave(dashboard),
    renameDashboard: (id: string, name: string) => { mockStored.set(id, { ...mockStored.get(id)!, name }); return Promise.resolve(); },
    deleteDashboard: (id: string) => { mockStored.delete(id); return Promise.resolve(); },
  },
}));

const widget = (id: string) => ({ id, type: WidgetType.TOP_SHORTS, title: id, dataSource: { endpoint: "/" }, layout: { x: 0, y: 0, w: 4, h: 4 } });
const dashboard = (id: string, isDefault: boolean): DashboardConfig => ({ id, name: id, description: "", widgets: [widget(`${id}-1`)], isDefault, createdAt: new Date(), updatedAt: new Date() });
const ids = (list: { id: string }[] = []) => list.map(({ id }) => id);

/** Longer than the wait before a change is saved. */
const later = () => act(async () => { await jest.advanceTimersByTimeAsync(6_000); });
async function desk() {
  const view = renderHook(() => useDashboards());
  await waitFor(() => expect(view.result.current.widgets).toHaveLength(1));
  await later();
  return view;
}

beforeEach(() => {
  jest.useFakeTimers();
  mockDown = false;
  mockSave.mockClear();
  mockStored.clear();
  mockStored.set("one", dashboard("one", true));
  mockStored.set("two", dashboard("two", false));
});
afterEach(() => jest.useRealTimers());

test("a widget added just before leaving the page is saved", async () => {
  const { result, unmount } = await desk();
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  unmount();
  await later();
  expect(mockStored.get("one")?.widgets).toHaveLength(2);
});

test("a widget added just before looking at another dashboard is saved", async () => {
  const { result } = await desk();
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  act(() => result.current.handleSelectDashboard("two"));
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  await later();
  expect(mockStored.get("one")?.widgets).toHaveLength(2);
  expect(ids(mockStored.get("two")?.widgets)[0]).toBe("two-1");
});

test("a dashboard looked away from comes back as it was left, and the next change keeps it", async () => {
  const { result } = await desk();
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  await later();
  expect(mockStored.get("one")?.widgets).toHaveLength(2);
  act(() => result.current.handleSelectDashboard("two"));
  await later();
  act(() => result.current.handleSelectDashboard("one"));
  await later();
  expect(result.current.widgets).toHaveLength(2);
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  await later();
  expect(mockStored.get("one")?.widgets).toHaveLength(3);
});

test("looking at another dashboard and back changes neither", async () => {
  const { result } = await desk();
  act(() => result.current.handleSelectDashboard("two"));
  expect(ids(result.current.widgets)).toEqual(["two-1"]);
  act(() => result.current.handleSelectDashboard("one"));
  expect(ids(result.current.widgets)).toEqual(["one-1"]);
  await later();
  expect(mockSave).not.toHaveBeenCalled();
});

test("a change waiting to be saved keeps a new name, and does not bring back what was deleted", async () => {
  const { result } = await desk();
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  await act(() => result.current.handleRenameDashboard("one", "Mining"));
  await later();
  expect(mockStored.get("one")).toMatchObject({ name: "Mining" });
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  await act(() => result.current.handleDeleteDashboard("one"));
  await later();
  expect([...mockStored.keys()]).toEqual(["two"]);
});

test("one change on its own is saved without another", async () => {
  const saved: string[] = [];
  const { result } = renderHook(() => useAutoSave({ debounceMs: 100, onSave: (one) => { saved.push(one.id); return Promise.resolve(); } }));
  act(() => result.current.markPending(dashboard("one", true)));
  await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
  expect(saved).toEqual(["one"]);
});

test("a save asked for while another is running is not dropped", async () => {
  const done: (() => void)[] = [];
  const saved: string[] = [];
  const onSave = (one: DashboardConfig) => { saved.push(one.name); return new Promise<void>((finish) => { done.push(finish); }); };
  const { result } = renderHook(() => useAutoSave({ debounceMs: 100, onSave }));
  act(() => result.current.markPending({ ...dashboard("one", true), name: "first" }));
  await act(async () => { await jest.advanceTimersByTimeAsync(150); });
  act(() => void result.current.saveNow({ ...dashboard("one", true), name: "second" }));
  await act(async () => { done[0]?.(); await jest.advanceTimersByTimeAsync(50); });
  expect(saved).toEqual(["first", "second"]);
});

test("a read that fails offers no new dashboard to edit in place of theirs, and can be tried again", async () => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  mockDown = true;
  const { result } = renderHook(() => useDashboards());
  await waitFor(() => expect(result.current.loadFailed).toBe(true));
  expect(result.current.dashboards).toEqual([]);
  mockDown = false;
  act(() => result.current.tryAgain());
  await waitFor(() => expect(result.current.widgets).toHaveLength(1));
  await later();
  expect(result.current).toMatchObject({ loadFailed: false, ready: true });
  expect(mockSave).not.toHaveBeenCalled();
});

test("a save that failed is kept, and goes with the next one", async () => {
  const saved: string[] = [];
  let down = true;
  const onSave = (one: DashboardConfig) => {
    if (down) return Promise.reject(new Error("down"));
    saved.push(one.id);
    return Promise.resolve();
  };
  const { result } = renderHook(() => useAutoSave({ debounceMs: 100, onSave }));
  await act(() => result.current.saveNow(dashboard("one", true)));
  expect(result.current).toMatchObject({ status: "error", error: "down" });
  down = false;
  await act(() => result.current.saveNow(dashboard("two", false)));
  expect(saved.sort()).toEqual(["one", "two"]);
});

test("Cancel puts back what the edit changed, the widget that started it included", async () => {
  const { result } = await desk();
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  act(() => result.current.handleRemoveWidget("one-1"));
  act(() => result.current.cancelEdit());
  expect(ids(result.current.widgets)).toEqual(["one-1"]);
  expect(result.current.isEditMode).toBe(false);
  await later();
  expect(ids(mockStored.get("one")?.widgets)).toEqual(["one-1"]);
});

test("Cmd+Z in a field undoes the typing, not the dashboard", async () => {
  const { result } = await desk();
  act(() => result.current.handleAddWidget(WidgetType.TOP_SHORTS));
  await later();
  const field = document.body.appendChild(document.createElement("input"));
  act(() => void field.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true })));
  expect(result.current.widgets).toHaveLength(2);
  act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true })));
  expect(result.current.widgets).toHaveLength(1);
});
