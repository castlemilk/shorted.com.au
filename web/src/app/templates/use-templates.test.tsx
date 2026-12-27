import { act, renderHook } from "@testing-library/react";
import { STARTER_DASHBOARD_TEMPLATES } from "~/@/lib/dashboard-templates";
import { useTemplates } from "./use-templates";

test("a choice in a tile of the preview holds until another desk is picked", () => {
  const { result } = renderHook(() => useTemplates(STARTER_DASHBOARD_TEMPLATES));
  const [first, second] = STARTER_DASHBOARD_TEMPLATES;
  const tile = first!.widgets[0]!;
  const settings = () => result.current.activeWidgets.find(({ id }) => id === tile.id)?.settings;

  act(() => result.current.handleTryWidgetSettings(tile.id, { period: "5y" }));
  expect(settings()).toEqual({ ...tile.settings, period: "5y" });
  act(() => result.current.handleTryWidgetSettings(tile.id, { limit: 3 }));
  expect(settings()).toMatchObject({ period: "5y", limit: 3 });
  expect(tile.settings?.period).not.toBe("5y");

  act(() => result.current.handleSelectTemplate(second!));
  expect(result.current.activeWidgets).toBe(second!.widgets);
  act(() => result.current.handleSelectTemplate(first!));
  expect(result.current.activeWidgets).toBe(first!.widgets);
});
