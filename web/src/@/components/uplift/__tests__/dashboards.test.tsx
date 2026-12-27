import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";
import type { WidgetConfig } from "~/@/types/dashboard";

/**
 * The saved layout of a phone's dashboard: its second widget was added over the first. The real
 * grid moves it down as it loads, and again when it learns how narrow the screen is.
 */
const mockWidgets = ["a", "b"].map((id) => ({
  id,
  type: "TOP_SHORTS",
  title: id,
  dataSource: { endpoint: "/x" },
  layout: { x: 0, y: 0, w: 5, h: 14 },
})) as unknown as WidgetConfig[];
const mockLayoutChange = jest.fn();
let mockEditing = false;
jest.mock("~/app/dashboards/use-dashboards", () => ({
  useDashboards: () => ({
    ready: true,
    dashboards: [],
    currentDashboard: { id: "d1", name: "Mine" },
    widgets: mockWidgets,
    variables: {},
    isEditMode: mockEditing,
    saveStatus: "idle",
    handleLayoutChange: mockLayoutChange,
  }),
}));
// What the grid measures its own width with.
let mockResize: (width: number) => void;
jest.mock("resize-observer-polyfill", () => {
  return class {
    constructor(tell: (entries: unknown[]) => void) {
      mockResize = (width) => tell([{ contentRect: { width } }]);
    }
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  };
});
jest.mock("next/dynamic", () => () => {
  const { DashboardGrid } = jest.requireActual<
    typeof import("~/@/components/dashboard/dashboard-grid")
  >("~/@/components/dashboard/dashboard-grid");
  return DashboardGrid;
});
jest.mock("react-grid-layout/css/styles.css", () => ({}));
jest.mock("react-resizable/css/styles.css", () => ({}));
jest.mock("~/styles/dashboard-grid.css", () => ({}));
jest.mock("@/lib/widget-registry", () => ({ widgetRegistry: { getComponent: () => new Promise(() => undefined) } }));
jest.mock("~/@/components/dashboard/widget-wrapper", () => ({ WidgetWrapper: () => null }));
jest.mock("~/@/components/dashboard/dashboard-chart-look-context", () => ({
  DashboardChartLookProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("~/@/components/dashboard/dashboard-switcher", () => ({ DashboardSwitcher: () => null }));
jest.mock("~/@/components/dashboard/save-status-indicator", () => ({ SaveStatusIndicator: () => null }));
jest.mock("~/@/components/dashboard/dashboard-variables-bar", () => ({
  DashboardVariablesBar: () => null,
}));

import { Dashboards } from "../ideas/dashboards";

beforeEach(() => mockLayoutChange.mockClear());

test("opening a dashboard on a phone is not a change to save", () => {
  mockEditing = false;
  render(<Dashboards />);
  act(() => mockResize(360));
  expect(mockLayoutChange).not.toHaveBeenCalled();
});

test("a layout being edited is saved, and nothing on the page says otherwise", () => {
  mockEditing = true;
  render(<Dashboards />);
  act(() => mockResize(360));
  expect(mockLayoutChange).toHaveBeenCalled();
  expect(screen.getByText(/Changes save themselves/)).toBeInTheDocument();
  // Neither did what it said: one only left editing, and the other undid nothing.
  expect(screen.queryByRole("button", { name: "Save layout" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
});
