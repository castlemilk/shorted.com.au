import { expect, test } from "@playwright/test";

test("BHP stock page renders the reported short interest", async ({ page }) => {
  const response = await page.goto("https://shorted.com.au/shorts/BHP", {
    waitUntil: "domcontentloaded",
  });
  expect(response?.status()).toBe(200);
  const summary = page.getByRole("region", { name: /BHP short interest/i });
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(/\d+(\.\d+)?%/);
});
