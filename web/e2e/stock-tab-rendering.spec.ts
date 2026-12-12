import { expect, test } from "./helpers/test";
import { STOCK_TABS, stockTabHref } from "../src/@/lib/stocks/stock-tabs";

// Check the accessibility tree in a real browser. A raw response can contain
// the right words while a streamed loading boundary keeps them hidden.
test.describe("Direct stock visits", () => {
  test.use({ javaScriptEnabled: false });

  for (const tab of STOCK_TABS) {
    test(`${tab.label} has an accessible heading before scripts run`, async ({ page }) => {
      const response = await page.goto(stockTabHref("BHP", tab.id));
      expect(response?.status()).toBe(200);
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: /BHP/ })).toHaveCount(1);
      await expect(main.getByRole("status", { name: "Loading", exact: true })).toHaveCount(0);
    });
  }

  test("a server-rendered filing link is usable without hydration", async ({ page }) => {
    const response = await page.goto("/shorts/COL/financials");
    expect(response?.status()).toBe(200);
    // Coverage can vary by environment. A displayed result with a source
    // must expose its link, including when the title pilot is off.
    const source = page.locator("a").filter({ hasText: /^Company filing/ });
    test.skip((await source.count()) === 0, "No sourced Coles result in this environment");
    await expect(source.first()).toBeVisible();
    await expect(source.first()).toHaveAttribute("href", /^https?:\/\//);
  });
});

test("Stock tab navigation shows a temporary skeleton while the next tab is pending", async ({ page }) => {
  await page.goto("/shorts/BHP", { waitUntil: "networkidle" });
  const nav = page.getByRole("navigation", { name: "Stock sections" });
  const financials = nav.getByRole("link", { name: "Financials" });
  let release!: () => void;
  const paused = new Promise<void>((resolve) => { release = resolve; });
  // Hold both the intent prefetch and the navigation. Focus alone must
  // leave the current tab intact.
  await page.route(/\/shorts\/BHP\/financials(?:\?|$)/, async (route) => {
    await paused;
    await route.fallback();
  });
  const loading = page.getByRole("status", { name: "Loading", exact: true });
  try {
    await financials.focus();
    await expect(loading).toHaveCount(0);
    await financials.press("Enter");
    await expect(loading).toBeVisible();
    await expect(nav).toBeVisible();
  } finally {
    release();
  }
  await expect(financials).toHaveAttribute("aria-current", "page");
  await expect(loading).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: /BHP/ })).toHaveCount(1);
});

test("Stock tab hydration preserves the server heading when page scripts arrive late", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const problems: string[] = [];
  const record = (message: string) => {
    if (/#418|#423|hydrat/i.test(message)) problems.push(message);
  };
  page.on("pageerror", (error) => record(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") record(message.text());
  });

  // Allow the layout to load while holding the tab's own client code.
  // Check the original DOM node: React can recover from a mismatch by
  // replacing the entire tree with a visually identical one.
  let release!: () => void;
  const paused = new Promise<void>((resolve) => { release = resolve; });
  let intercepted = false;
  await page.route(/\/_next\/static\/chunks\/app\/.*\/financials\/page[^/]*\.js(?:\?|$)/, async (route) => {
    intercepted = true;
    await paused;
    await route.fallback();
  });

  const heading = page.getByRole("heading", { level: 1, name: /BHP/ });
  let original;
  try {
    await page.goto("/shorts/BHP/financials", { waitUntil: "commit" });
    await expect.poll(() => intercepted).toBe(true);
    await expect(heading).toHaveCount(1);
    original = await heading.evaluateHandle((node) => node);
  } finally {
    release();
  }

  await page.waitForLoadState("load");
  // On a phone, the tab bar measures its overflow only after hydration.
  const nav = page.getByRole("navigation", { name: "Stock sections" });
  await expect(nav.locator(":scope > div")).toHaveAttribute("data-scroll-end", "true");
  expect(await original.evaluate((node) => node.isConnected)).toBe(true);
  expect(problems).toEqual([]);
});
