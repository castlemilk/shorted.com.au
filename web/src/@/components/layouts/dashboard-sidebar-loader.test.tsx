import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import { UpliftLookProvider } from "~/@/components/uplift/look";
import { DashboardLayout } from "./dashboard-layout";

jest.mock("~/@/components/ui/sidebar", () => ({ Sidebar: () => <nav aria-label="Old menu" /> }));

test("the current look has its menu beside the page", async () => {
  render(<DashboardLayout>Page</DashboardLayout>);
  expect(await screen.findByRole("navigation", { name: "Old menu" })).toBeInTheDocument();
});

// The redesign serves some pages of the current look whole, and a member saw both menus there.
test("the redesign never shows the menu of the current look", async () => {
  render(
    <UpliftLookProvider>
      <DashboardLayout>Page</DashboardLayout>
    </UpliftLookProvider>,
  );
  // As long as the menu above took to arrive.
  await waitFor(() => expect(screen.getByText("Page")).toBeInTheDocument());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
});
