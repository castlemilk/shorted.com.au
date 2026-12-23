import { act, render } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";

import { ConditionalHeader } from "~/app/conditional-header";
import { ConditionalFooter } from "~/app/conditional-footer";

/**
 * The uplift side of the root layout's chrome mounts (app/conditional-header,
 * app/conditional-footer): the look comes from <html data-ui>, which the head
 * script sets before React starts.
 */

const mockPathname = { value: "/" };
jest.mock("next/navigation", () => ({
  usePathname: () => mockPathname.value,
}));

jest.mock("~/@/components/ui/site-header", () => ({
  __esModule: true,
  default: () => <header data-testid="classic-header">classic</header>,
}));
jest.mock("~/@/components/ui/site-footer", () => ({
  __esModule: true,
  default: () => <footer data-testid="classic-footer">classic</footer>,
}));
jest.mock("~/@/components/chrome/uplift/site-header", () => ({
  __esModule: true,
  default: ({ search }: { search?: boolean }) => (
    <header data-testid="uplift-header" data-search={String(search)} />
  ),
}));
jest.mock("~/@/components/chrome/uplift/site-footer", () => ({
  __esModule: true,
  default: ({ copyrightYear }: { copyrightYear: number }) => (
    <footer data-testid="uplift-footer">{copyrightYear}</footer>
  ),
}));

beforeEach(() => document.documentElement.setAttribute("data-ui", "uplift"));
afterEach(() => document.documentElement.removeAttribute("data-ui"));

it("draws the uplift's header, with its search off on the home page only, and not today's", () => {
  const searchOn = (pathname: string) => {
    mockPathname.value = pathname;
    const view = render(<ConditionalHeader />);
    const value = view.getByTestId("uplift-header").getAttribute("data-search");
    expect(view.queryByTestId("classic-header")).toBeNull();
    view.unmount();
    return value;
  };
  expect(searchOn("/")).toBe("false");
  expect(searchOn("/uplift/home")).toBe("false");
  expect(searchOn("/top")).toBe("true");
});

// The server renders both looks; the browser hydrates the visible one and
// leaves the other's server HTML alone (hidden by CSS), with no hydration error.
it("hydrates the server's two-look HTML without a mismatch, keeping the hidden look's markup", async () => {
  mockPathname.value = "/top";
  const tree = (
    <>
      <ConditionalHeader />
      <ConditionalFooter copyrightYear={2026} />
    </>
  );
  // Server: no `window`, so both looks render in full.
  const win = global.window;
  // @ts-expect-error simulate the server render
  delete global.window;
  let html: string;
  try {
    html = renderToString(tree);
  } finally {
    global.window = win;
  }
  expect(html).toContain('data-testid="classic-header"');
  expect(html).toContain('data-testid="uplift-header"');

  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.appendChild(host);
  const errors: unknown[] = [];
  const consoleError = jest.spyOn(console, "error").mockImplementation((...args) => errors.push(args));
  let root: ReturnType<typeof hydrateRoot> | undefined;
  try {
    await act(async () => {
      root = hydrateRoot(host, tree, { onRecoverableError: (e) => errors.push(e) });
    });
    expect(errors).toEqual([]);
    // The classic tree's server HTML is still there, untouched and unhydrated.
    const classic = host.querySelector('[data-testid="classic-header"]');
    expect(classic).not.toBeNull();
    expect(Object.keys(classic as Element).some((k) => k.startsWith("__reactFiber"))).toBe(false);
    // The uplift tree is React's.
    const uplift = host.querySelector('[data-testid="uplift-header"]');
    expect(Object.keys(uplift as Element).some((k) => k.startsWith("__reactFiber"))).toBe(true);
  } finally {
    if (root) await act(async () => root?.unmount());
    host.remove();
    consoleError.mockRestore();
  }
});
