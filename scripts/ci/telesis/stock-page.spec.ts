import { expect, test } from "@playwright/test";

const stockURL = "https://shorted.com.au/shorts/BHP";

test.use({ serviceWorkers: "block" });

test("BHP stock page renders the reported short interest", async ({ page }) => {
  const proof = process.env.TELESIS_TEST_BROWSER_IDENTITY;
  if (!proof) throw new Error("Shorted browser identity unavailable");
  await page.route(stockURL, async (route) => {
    const request = route.request();
    if (request.method() !== "GET" || !request.isNavigationRequest() ||
        request.frame() !== page.mainFrame() || request.url() !== stockURL) {
      await route.continue();
      return;
    }
    // A proof belongs to one navigation. The browser follows any redirect
    // itself, without inheriting the authenticated request headers.
    const upstream = await route.fetch({
      headers: { ...request.headers(), "x-shorted-browser-proof": proof },
      maxRedirects: 0,
    });
    await route.fulfill({ response: upstream });
  });
  const response = await page.goto(stockURL, {
    waitUntil: "domcontentloaded",
  });
  expect(response?.url()).toBe(stockURL);
  expect(response?.status()).toBe(200);
  const summary = page.getByRole("region", { name: /BHP short interest/i });
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(/\d+(\.\d+)?%/);
});
