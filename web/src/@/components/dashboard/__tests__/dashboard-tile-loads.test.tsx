import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";
import { Suspense, use, type ReactNode } from "react";
import { WidgetType, type WidgetConfig } from "~/@/types/dashboard";
import { DashboardGrid } from "../dashboard-grid";

const getComponent = jest.fn(async () => () => <p>The figures</p>);
jest.mock("@/lib/widget-registry", () => ({
  widgetRegistry: { getComponent: () => getComponent(), getDefinition: () => undefined },
}));
jest.mock("react-grid-layout/css/styles.css", () => ({}));
jest.mock("react-resizable/css/styles.css", () => ({}));
jest.mock("~/styles/dashboard-grid.css", () => ({}));
jest.mock("../widget-wrapper", () => ({
  WidgetWrapper: ({ children }: { children: ReactNode }) => <section>{children}</section>,
}));

const widget: WidgetConfig = {
  id: "one",
  type: WidgetType.TOP_SHORTS,
  title: "Top shorts",
  dataSource: {} as WidgetConfig["dataSource"],
  layout: { x: 0, y: 0, w: 4, h: 6 },
};
const grid = (
  <DashboardGrid
    widgets={[widget]}
    isEditMode
    onLayoutChange={jest.fn()}
    onRemoveWidget={jest.fn()}
    onEditWidget={jest.fn()}
  />
);
beforeEach(() => getComponent.mockClear());

// A tile asked for its code while it was being drawn. When React threw that drawing away, the
// answer started the next one, and pressing Edit could leave the page drawing without end.
test("a tile that is drawn but not put on the page asks for nothing", async () => {
  const never = new Promise<never>(() => undefined);
  const Waits = () => use(never);
  await act(async () => {
    render(
      <Suspense fallback="Waiting">
        {grid}
        <Waits />
      </Suspense>,
    );
  });
  expect(screen.getByText("Waiting")).toBeInTheDocument();
  expect(getComponent).not.toHaveBeenCalled();
});

test("a tile on the page asks once and shows what it got", async () => {
  await act(async () => {
    render(grid);
  });
  expect(await screen.findByText("The figures")).toBeInTheDocument();
  expect(getComponent).toHaveBeenCalledTimes(1);
});
