import { render } from "@testing-library/react";

const mockPathname = { value: "/" };
const mockSegment: { value: string | null } = { value: null };

jest.mock("next/navigation", () => ({
  usePathname: () => mockPathname.value,
  useSelectedLayoutSegment: () => mockSegment.value,
}));

// A preview deployment shows the "Preview Environment" banner, which the chrome-less
// routes must not show. Top level: a mock inside a describe would be hoisted there only,
// after the banner has already imported the real module.
jest.mock("~/@/config/environment", () => ({
  config: {
    isDevelopment: false,
    features: { showEnvironmentBanner: true },
    api: { url: "https://api.shorted.com.au" },
  },
  getPreviewPRNumber: () => null,
  isPreviewDeployment: () => true,
}));

jest.mock("~/@/components/ui/site-header", () => ({
  __esModule: true,
  default: () => <header data-testid="site-header">header</header>,
}));

jest.mock("~/@/components/ui/site-footer", () => ({
  __esModule: true,
  default: ({ copyrightYear }: { copyrightYear: number }) => (
    <footer data-testid="site-footer">{copyrightYear}</footer>
  ),
}));

import { ConditionalHeader } from "../conditional-header";
import { ConditionalFooter } from "../conditional-footer";
import { EnvironmentBanner } from "~/@/components/ui/environment-banner";

function chromeOn(pathname: string) {
  mockPathname.value = pathname;
  const header = render(<ConditionalHeader />);
  const footer = render(<ConditionalFooter copyrightYear={2026} />);
  const result = {
    header: !!header.queryByTestId("site-header"),
    footer: !!footer.queryByTestId("site-footer"),
  };
  header.unmount();
  footer.unmount();
  return result;
}

// The OAuth flow renders without site chrome. A consent screen is a decision,
// and a nav bar full of links beside it is an invitation to wander off
// mid-authorisation, which is why Google, GitHub and Slack all render theirs
// bare. It is also a layout dependency: the success screen uses min-h-screen,
// which is only correct while nothing else contributes height.
describe("site chrome on the OAuth flow", () => {
  it("passes the server-rendered copyright year to the visible footer", () => {
    mockPathname.value = "/";
    const footer = render(<ConditionalFooter copyrightYear={2026} />);
    expect(footer.getByTestId("site-footer")).toHaveTextContent("2026");
  });

  it("is absent on the consent route", () => {
    expect(chromeOn("/oauth/authorize")).toEqual({
      header: false,
      footer: false,
    });
  });

  // Scoped to "/oauth/" with the slash, so a future top-level route that merely
  // starts with those letters does not silently lose its chrome.
  it("does not swallow a route that merely starts the same way", () => {
    expect(chromeOn("/oauthenticated")).toEqual({ header: true, footer: true });
    expect(chromeOn("/oauth-help")).toEqual({ header: true, footer: true });
  });

  // Sign-in KEEPS its chrome, deliberately. It is an ordinary site page, and
  // the header is a place the brand is visible while someone types a password.
  it("is present on sign-in, which is part of the site", () => {
    expect(chromeOn("/signin")).toEqual({ header: true, footer: true });
  });

  it("leaves the rest of the site alone", () => {
    for (const path of ["/", "/top", "/housing", "/politicians"]) {
      expect(chromeOn(path)).toEqual({ header: true, footer: true });
    }
  });

  // The pre-existing exclusions must survive this change.
  it("keeps the embed and roadmap rules", () => {
    expect(chromeOn("/embed/chart")).toEqual({ header: false, footer: false });
    expect(chromeOn("/embed/discord")).toEqual({
      header: false,
      footer: false,
    });
    // Roadmap drops only the footer, so it can use the space below the nav.
    expect(chromeOn("/roadmap")).toEqual({ header: true, footer: false });
  });
});

// The chart share page (/chart/<code>) is a full-screen chart with its own bar
// back to the stock page; the site's header would take a phone's first 64px.
describe("site chrome on the chart share page", () => {
  it("is absent on /chart/<code>", () => {
    expect(chromeOn("/chart/WBT")).toEqual({ header: false, footer: false });
  });

  it("does not swallow a route that merely starts the same way", () => {
    expect(chromeOn("/charts")).toEqual({ header: true, footer: true });
    expect(chromeOn("/chartbook")).toEqual({ header: true, footer: true });
  });
});

// An uplift page is served at the current page's address with its own header and footer
// (app/uplift/layout.tsx). The route tree says which one it is; the path cannot.
describe("site chrome on an uplift page", () => {
  afterEach(() => {
    mockSegment.value = null;
  });

  it("is absent, whatever the path reads", () => {
    mockSegment.value = "uplift";
    for (const path of ["/", "/uplift", "/top"]) {
      expect(chromeOn(path)).toEqual({ header: false, footer: false });
    }
  });

  it("stays on every other page", () => {
    mockSegment.value = "top";
    expect(chromeOn("/top")).toEqual({ header: true, footer: true });
  });
});

// The header and every banner read one list (chromeless-routes.ts). The preview banner
// used to ignore it, so a chart opened on a preview showed "Preview Environment" above it.
describe("environment banner on chrome-less routes", () => {
  const bannerOn = (pathname: string) => {
    mockPathname.value = pathname;
    const banner = render(<EnvironmentBanner />);
    const shown = banner.queryByText("Preview Environment") !== null;
    banner.unmount();
    return shown;
  };

  it("shows on the site", () => {
    expect(bannerOn("/")).toBe(true);
  });

  it.each(["/embed/discord", "/embed/chart", "/chart/WBT"])(
    "is absent on %s",
    (path) => {
      expect(bannerOn(path)).toBe(false);
    },
  );
});
