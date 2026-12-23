import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useSession } from "next-auth/react";
import { renderToString } from "react-dom/server";

import { MainNav } from "../main-nav";
import { isActivePath } from "../site-nav-data";

const mockPush = jest.fn();
const mockPathname = { value: "/" };
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockPathname.value,
}));

// setup.ts mocks the utils module down to `cn`; the locked click needs the real one.
jest.mock("~/@/lib/utils", () => jest.requireActual("~/@/lib/utils"));

// The pill's right end is not under test here.
jest.mock("../user-auth-nav", () => ({ UserAuthNav: () => null }));
jest.mock("../nav-search-input", () => ({ NavSearchInput: () => <input aria-label="Search ASX stocks" /> }));
jest.mock("../mobile-nav", () => ({ MobileNav: () => null }));
jest.mock("../theme-toggle", () => ({ ThemeToggle: () => null }));

const mockUseSession = useSession as jest.Mock;

beforeEach(() => {
  mockPush.mockReset();
  mockPathname.value = "/";
  mockUseSession.mockReturnValue({ data: { user: { id: "u1" } }, status: "authenticated" });
});
afterEach(() => mockUseSession.mockReset());

describe("isActivePath", () => {
  it.each([
    ["/", "/", true],
    ["/top", "/", false],
    ["/ownership", "/ownership", true],
    ["/ownership/map", "/ownership", true],
    ["/ownershipx", "/ownership", false],
    ["/anything", "", false],
  ])("%s under %s is %s", (pathname, href, expected) => {
    expect(isActivePath(pathname, href)).toBe(expected);
  });
});

it("marks the current section's link with aria-current, and only that one", () => {
  mockPathname.value = "/reports/2026-W50";
  render(<MainNav />);
  const current = screen.getAllByRole("link", { current: "page" });
  expect(current).toHaveLength(1);
  expect(current[0]).toHaveAttribute("href", "/reports");
});

describe("menus", () => {
  it("opens on click, closes on Escape and hands focus back to its button", () => {
    render(<MainNav />);
    const views = screen.getByRole("button", { name: "Views" });
    expect(views).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(views);
    expect(views).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByRole("region", { name: "Views" });
    expect(within(panel).getByRole("link", { name: /Top shorted/ })).toHaveAttribute("href", "/top");

    act(() => within(panel).getByRole("link", { name: /Screener/ }).focus());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(views).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: "Views" })).toBeNull();
    expect(views).toHaveFocus();
  });

  it("closes on a pointer press outside the header", () => {
    render(<MainNav />);
    const products = screen.getByRole("button", { name: "Products" });
    fireEvent.click(products);
    fireEvent.pointerDown(document.body);
    expect(products).toHaveAttribute("aria-expanded", "false");
  });

  it("puts both panels in the server HTML, hidden, with their links", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToString(<MainNav />);
    for (const id of ["site-menu-products", "site-menu-views"]) {
      const panel = host.querySelector(`#${id}`);
      expect(panel).not.toBeNull();
      expect(panel).toHaveAttribute("hidden");
    }
    const hrefs = [...host.querySelectorAll("#site-menu-views a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/top", "/shorts", "/screener", "/economy", "/stocks"]));
  });
});

describe("a locked link, signed out", () => {
  beforeEach(() => mockUseSession.mockReturnValue({ data: null, status: "unauthenticated" }));

  const dashboards = () => {
    render(<MainNav />);
    fireEvent.click(screen.getByRole("button", { name: "Products" }));
    return screen.getByRole("link", { name: /Dashboards/ });
  };

  it("keeps its real href and sends a plain click to sign in", () => {
    const link = dashboards();
    expect(link).toHaveAttribute("href", "/dashboards");
    fireEvent.click(link);
    expect(mockPush).toHaveBeenCalledWith("/signin?callbackUrl=%2Fdashboards");
  });

  it("lets a modified click through to the real page", () => {
    fireEvent.click(dashboards(), { metaKey: true });
    expect(mockPush).not.toHaveBeenCalled();
  });
});

it("leaves the search out when told to (the home page has its own)", () => {
  const { rerender } = render(<MainNav />);
  expect(screen.getByRole("textbox", { name: "Search ASX stocks" })).toBeInTheDocument();
  rerender(<MainNav search={false} />);
  expect(screen.queryByRole("textbox", { name: "Search ASX stocks" })).toBeNull();
});
