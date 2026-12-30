/**
 * DashboardSwitcher stories. The menu and its dialogs render in portals, so the play function looks
 * for them in document.body.
 */
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import type { DashboardConfig } from "~/@/types/dashboard";
import { DashboardSwitcher } from "./dashboard-switcher";

const day = new Date("2026-12-01T00:00:00Z");
const dashboard = (id: string, name: string, isDefault: boolean): DashboardConfig => ({
  id,
  name,
  isDefault,
  widgets: [],
  createdAt: day,
  updatedAt: day,
});

const meta = {
  title: "Dashboard/DashboardSwitcher",
  component: DashboardSwitcher,
  args: {
    dashboards: [dashboard("a", "My Dashboard", true), dashboard("b", "Lithium", false)],
    currentDashboardId: "a",
    onSelect: fn(),
    onCreate: fn(),
    onRename: fn(),
    onDuplicate: fn(),
    onDelete: fn(),
    onSetDefault: fn(),
    onExport: fn(),
    onImport: fn(),
  },
} satisfies Meta<typeof DashboardSwitcher>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The page can still be pressed after a dialog that the menu opened. When the menu was modal too,
 * the body stayed at "pointer-events: none" and the page answered nothing until a reload.
 */
export const MadeFromTheMenu: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByRole("button", { name: /My Dashboard/ }));
    await userEvent.click(await page.findByRole("menuitem", { name: /create|new/i }));
    const dialog = within(await page.findByRole("dialog"));
    await userEvent.type(dialog.getByRole("textbox"), "Second");
    await userEvent.click(dialog.getByRole("button", { name: /create/i }));
    await waitFor(() => expect(args.onCreate).toHaveBeenCalledWith("Second"));
    await waitFor(() => expect(page.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getComputedStyle(document.body).pointerEvents).not.toBe("none"));
  },
};

/**
 * The keyboard can rename the open dashboard, and is back on the menu's button afterwards. The name
 * of a rename that was cancelled does not turn up as the name of a new dashboard.
 */
export const RenamedByKeyboard: Story = {
  tags: ["no-visual"],
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    const button = within(canvasElement).getByRole("button", { name: /My Dashboard/ });
    const open = async (item: string) => {
      button.focus();
      await userEvent.keyboard("{Enter}");
      const wanted = await page.findByRole("menuitem", { name: item });
      for (let i = 0; i < 9 && document.activeElement !== wanted; i++)
        await userEvent.keyboard("{ArrowDown}");
      await userEvent.keyboard("{Enter}");
      const dialog = within(await page.findByRole("dialog"));
      await waitFor(() => expect(dialog.getByRole("textbox")).toHaveFocus());
      // While the menu fades out it still takes Escape for itself.
      await waitFor(() => expect(document.querySelector("[role=menu]")).toBeNull());
      return dialog;
    };
    const closed = async () => {
      await waitFor(() => expect(page.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(button).toHaveFocus());
    };

    let dialog = await open("Rename Current");
    await expect(dialog.getByRole("textbox")).toHaveValue("My Dashboard");
    await userEvent.keyboard("{Escape}");
    await closed();

    dialog = await open("New Dashboard");
    await expect(dialog.getByRole("textbox")).toHaveValue("");
    await userEvent.keyboard("{Escape}");
    await closed();

    dialog = await open("Rename Current");
    await userEvent.type(dialog.getByRole("textbox"), " two{Enter}");
    await waitFor(() => expect(args.onRename).toHaveBeenCalledWith("a", "My Dashboard two"));
    await closed();
  },
};
