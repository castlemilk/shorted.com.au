import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { UserAuthNav } from "~/@/components/ui/user-auth-nav";
import { UpliftHeader } from "../header";

let mockSubscription: { stripeCustomerId?: string } | null = null;
jest.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { id: "u1", name: "Sam" } }, status: "authenticated" }),
}));
jest.mock("~/@/hooks/use-subscription", () => ({
  useSubscription: () => ({ isPremium: true, isLoading: false, subscription: mockSubscription }),
}));
jest.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSelectedLayoutSegments: () => [],
  useRouter: () => ({ push: jest.fn(), prefetch: jest.fn() }),
}));
// Radix does not load under jest. Its menu, as far as this page can tell.
jest.mock("~/@/components/ui/dropdown-menu", () => {
  type Part = { children: React.ReactNode; className?: string };
  type Root = Part & { onOpenChange?: (open: boolean) => void };
  const React = jest.requireActual<typeof import("react")>("react");
  const Menu = React.createContext({ open: false, toggle: (): void => undefined });
  return {
    DropdownMenu: function Menus({ children, onOpenChange }: Root) {
      const [open, setOpen] = React.useState(false);
      const toggle = () => {
        setOpen(!open);
        onOpenChange?.(!open);
      };
      return <Menu.Provider value={{ open, toggle }}>{children}</Menu.Provider>;
    },
    DropdownMenuTrigger: function Trigger({ children }: Part) {
      const { toggle } = React.useContext(Menu);
      return (
        <div data-testid="member" onClick={toggle}>
          {children}
        </div>
      );
    },
    DropdownMenuContent: function Content({ children }: Part) {
      return React.useContext(Menu).open ? children : null;
    },
    DropdownMenuItem: ({ children, className }: Part) => (
      <div role="menuitem" className={className}>
        {children}
      </div>
    ),
    DropdownMenuSeparator: () => null,
  };
});
jest.mock("~/@/hooks/use-flag", () => ({ useFlag: () => false }));
jest.mock("~/@/components/ui/mode-toggle", () => ({ ModeToggle: () => null }));
jest.mock("~/@/components/ui/sign-out", () => ({ SignOut: () => null }));
jest.mock("~/@/components/ui/sign-in", () => ({ SignIn: () => null }));

const openMenu = () => fireEvent.click(screen.getByTestId("member"));
const items = () =>
  screen
    .getAllByRole("menuitem")
    .map((item) => [item.textContent, item.querySelector("a")?.getAttribute("href")]);

test("the member's menu has the way to alerts and billing, and no link stands out", () => {
  mockSubscription = { stripeCustomerId: "cus_1" };
  render(<UpliftHeader />);
  openMenu();
  expect(items()).toEqual(
    expect.arrayContaining([
      ["Alerts", "/alerts"],
      ["Billing", "/billing/portal"],
      ["API docs", "/docs/api"],
    ]),
  );
  for (const item of screen.getAllByRole("menuitem")) expect(item).not.toHaveClass("text-primary");
});

test("an account that has never paid has no billing page", () => {
  mockSubscription = {};
  render(<UpliftHeader />);
  openMenu();
  expect(screen.queryByRole("menuitem", { name: "Billing" })).toBeNull();
});

test("opening the member's menu closes the page menu", () => {
  const { container } = render(<UpliftHeader />);
  const toggle = container.querySelector(".sh-nav-toggle")!;
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  openMenu();
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(items().length).toBeGreaterThan(0);
});

test("today's look keeps its menu", () => {
  mockSubscription = { stripeCustomerId: "cus_1" };
  render(<UserAuthNav />);
  openMenu();
  expect(items().slice(0, 4)).toEqual([
    ["My Portfolio", "/portfolio"],
    ["Dashboards", "/dashboards"],
    ["Developer", "/developer"],
    ["API Documentation", "/docs/api"],
  ]);
  expect(screen.queryByRole("menuitem", { name: "Billing" })).toBeNull();
});
