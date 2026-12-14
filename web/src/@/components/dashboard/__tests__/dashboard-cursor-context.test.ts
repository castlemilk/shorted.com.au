import { createDashboardCursorStore } from "../dashboard-cursor-context";

describe("createDashboardCursorStore", () => {
  it("publishes timestamps and notifies subscribers", () => {
    const store = createDashboardCursorStore();
    const seen: Array<number | null> = [];
    const unsubscribe = store.subscribe(() => {
      seen.push(store.getSnapshot()?.timestamp ?? null);
    });

    store.publish("widget-a", 1_700_000_000_000);
    expect(store.getSnapshot()).toEqual({
      source: "widget-a",
      timestamp: 1_700_000_000_000,
      pinned: false,
    });
    expect(seen).toEqual([1_700_000_000_000]);

    // Clearing restores null when no other candidate exists.
    store.clear("widget-a");
    expect(store.getSnapshot()).toBeNull();
    unsubscribe();
  });

  it("does not allow unpinned hover to override a pinned cursor from another widget", () => {
    const store = createDashboardCursorStore();
    store.publish("widget-a", 1_700_000_000_000, true);
    store.publish("widget-b", 1_700_086_400_000, false);

    expect(store.getSnapshot()?.source).toBe("widget-a");
    expect(store.getSnapshot()?.pinned).toBe(true);

    // Clearing the pinned source falls back to the remaining candidate.
    store.clear("widget-a");
    expect(store.getSnapshot()?.source).toBe("widget-b");
  });
});
