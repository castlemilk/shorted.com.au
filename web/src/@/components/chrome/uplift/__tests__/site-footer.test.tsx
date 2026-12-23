import { render, screen } from "@testing-library/react";
import { useSession } from "next-auth/react";

import SiteFooter from "../site-footer";
import { footerColumns } from "../site-nav-data";

jest.mock("next-auth/react", () => ({ useSession: jest.fn() }));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => "/top",
}));

const mockUseSession = useSession as jest.Mock;

/** The footer's anchor for a destination. */
function footerLink(href: string): HTMLElement {
  const link = screen.getAllByRole("link").find((a) => a.getAttribute("href") === href);
  if (!link) throw new Error(`no footer link to ${href}`);
  return link;
}

const AUTH_ONLY = footerColumns()
  .flatMap((column) => column.links)
  .filter((link) => link.requiresAuth)
  .map((link) => link.href);

afterEach(() => mockUseSession.mockReset());

// Signed out, the auth-only pages redirect to the noindexed /signin, and the
// footer is on every page. The server renders with no session, so this is
// what crawlers read.
describe("the uplift footer's auth-only links", () => {
  it("covers the pages that redirect a signed-out visitor", () => {
    expect(AUTH_ONLY).toEqual(expect.arrayContaining(["/dashboards", "/portfolio", "/chat"]));
  });

  it("are nofollow for a signed-out visitor, and nothing else is", () => {
    mockUseSession.mockReturnValue({ data: null, status: "unauthenticated" });
    render(<SiteFooter copyrightYear={2026} />);
    for (const href of AUTH_ONLY) {
      expect(footerLink(href)).toHaveAttribute("rel", "nofollow");
    }
    for (const href of ["/top", "/industry-intelligence", "/roadmap", "/data"]) {
      expect(footerLink(href)).not.toHaveAttribute("rel");
    }
  });

  it("are followed for a signed-in visitor", () => {
    mockUseSession.mockReturnValue({ data: { user: { id: "u1" } }, status: "authenticated" });
    render(<SiteFooter copyrightYear={2026} />);
    for (const href of AUTH_ONLY) {
      expect(footerLink(href)).not.toHaveAttribute("rel");
    }
  });
});
