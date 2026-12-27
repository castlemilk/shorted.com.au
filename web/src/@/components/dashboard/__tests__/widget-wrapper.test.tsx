import { fireEvent, render, screen } from "@testing-library/react";
import { WidgetType, type WidgetConfig } from "~/@/types/dashboard";
import { WidgetWrapper } from "../widget-wrapper";

// Radix menus do not load here. Its menu is pressed in widget-wrapper.stories.tsx, in a browser.
jest.mock("~/@/components/ui/dropdown-menu", () => {
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    DropdownMenu: Box,
    DropdownMenuContent: Box,
    DropdownMenuItem: Box,
    DropdownMenuTrigger: Box,
  };
});

const config = {
  id: "w",
  type: WidgetType.TOP_SHORTS,
  title: "Top shorts",
  dataSource: { endpoint: "", refreshInterval: 300 },
  layout: { x: 0, y: 0, w: 1, h: 1 },
} as WidgetConfig;

test("a tile leaves the whole screen on Escape, and when the dashboard is edited", () => {
  const tile = (isEditMode: boolean) => (
    <WidgetWrapper config={config} isEditMode={isEditMode}>
      <p>figures</p>
    </WidgetWrapper>
  );
  const { container, rerender } = render(tile(false));
  const full = () => container.querySelector("[data-fullscreen]");
  fireEvent.click(screen.getByRole("button", { name: /Expand/ }));
  expect(full()).not.toBeNull();
  rerender(tile(true));
  expect(full()).toBeNull();
  rerender(tile(false));
  expect(full()).not.toBeNull();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(full()).toBeNull();
});

test("its menu is there where the tile can be configured, and offers no refresh, which did nothing", () => {
  const { rerender } = render(<WidgetWrapper config={config}><p>figures</p></WidgetWrapper>);
  expect(screen.queryByRole("button", { name: /Widget options/ })).toBeNull();
  rerender(<WidgetWrapper config={config} onEdit={jest.fn()}><p>figures</p></WidgetWrapper>);
  expect(screen.getByText("Configure Widget")).toBeInTheDocument();
  expect(screen.queryByText(/^Refresh/)).toBeNull();
});
