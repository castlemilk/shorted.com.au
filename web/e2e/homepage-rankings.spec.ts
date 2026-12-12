import { expect, test } from "./helpers/test";

// Exercise the first response without the dashboard bundle or hydration.
test.describe("Server-rendered rankings", () => {
  test.use({ javaScriptEnabled: false });

  for (const width of [390, 1280]) {
    test(`opens by keyboard and links to stocks at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const disclosure = page.locator("details").filter({
        has: page.locator("summary", { hasText: "View rankings as a table" }),
      });
      const control = disclosure.locator("summary");
      const table = disclosure.locator("table");
      await expect(control).toBeVisible();
      await expect(table).toBeHidden();
      await control.focus();
      await page.keyboard.press("Enter");
      await expect(table).toBeVisible();
      await expect(table.locator("caption time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}$/);
      const first = table.locator("tbody a").first();
      await expect(first).toHaveAttribute("href", /^\/shorts\/[A-Z0-9]{3,4}$/);
      await expect(table.locator("tbody tr").first()).toContainText(/\d+\.\d{2}%/);
      expect(await table.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await control.press("Space");
      await expect(table).toBeHidden();
      await page.keyboard.press("Tab");
      await expect(first).not.toBeFocused();
    });
  }
});
