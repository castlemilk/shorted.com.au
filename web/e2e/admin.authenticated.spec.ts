import { test, expect } from "./helpers/test";

/**
 * Admin Dashboard Tests - Require Admin Authentication
 *
 * These tests verify:
 * 1. Admin users can access the dashboard
 * 2. Dashboard displays correct structure
 * 3. Sync status data is shown correctly
 */

test.describe("Admin Dashboard - Authenticated Admin", () => {
  test("can access admin dashboard", async ({ page }) => {
    await page.goto("/admin", { timeout: 15000 });
    await page.waitForLoadState("domcontentloaded", { timeout: 5000 });

    // Should be on admin page
    expect(page.url()).toContain("/admin");

    // Dashboard heading should be visible
    await expect(page.locator("h1").first()).toContainText("Admin", {
      timeout: 5000,
    });
  });

  test("displays jobs, housing and market-data status cards", async ({ page }) => {
    await page.goto("/admin", { timeout: 15000 });
    await page.waitForLoadState("domcontentloaded", { timeout: 5000 });

    await expect(
      page.getByRole("heading", { name: "All Async Jobs" }),
    ).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByRole("heading", { name: "Housing crawl", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Market Data Sync — record detail" }),
    ).toBeVisible();
  });

  test("displays sync history table", async ({ page }) => {
    await page.goto("/admin", { timeout: 15000 });
    await page.waitForLoadState("domcontentloaded", { timeout: 5000 });

    // Scope to the market-data table; the jobs and housing cards have their
    // own tables on the same page.
    const table = page.locator("table").filter({
      has: page.locator("th").filter({ hasText: /^Shorts$/ }),
    });
    await expect(table).toBeVisible({ timeout: 5000 });

    // Table should have expected headers (case-insensitive text matching)
    await expect(
      table.locator("th").filter({ hasText: /Status/i }),
    ).toBeVisible();
    await expect(
      table.locator("th").filter({ hasText: /Started/i }),
    ).toBeVisible();
    await expect(
      table.locator("th").filter({ hasText: /Duration/i }),
    ).toBeVisible();
  });

  test("shows market-data rows or its explicit empty state", async ({ page }) => {
    await page.goto("/admin", { timeout: 15000 });
    await page.waitForLoadState("domcontentloaded", { timeout: 5000 });

    const table = page.locator("table").filter({
      has: page.locator("th").filter({ hasText: /^Shorts$/ }),
    });
    await expect(table).toBeVisible({ timeout: 5000 });
    const rows = table.locator("tbody tr");
    await expect(rows.first()).toBeVisible();
    const emptyState = table.getByText("No market-data sync runs recorded.", {
      exact: true,
    });

    if ((await emptyState.count()) > 0) {
      await expect(emptyState).toBeVisible();
      await expect(rows).toHaveCount(1);
      await expect(rows.first().locator("td")).toHaveAttribute("colspan", "8");
      return;
    }

    // A real market-data row has all eight columns. Other cards' rows and an
    // unrecognised one-cell empty row cannot make this assertion pass.
    for (const row of await rows.all()) {
      await expect(row.locator("td")).toHaveCount(8);
    }
  });

  test("does not show error state", async ({ page }) => {
    await page.goto("/admin", { timeout: 15000 });
    await page.waitForLoadState("domcontentloaded", { timeout: 5000 });

    // Should not show error boundary
    await expect(page.getByText(/something went wrong/i)).not.toBeVisible({
      timeout: 1000,
    });

    // Should not show error in page content
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("Error:");
  });
});

test.describe("Admin Dashboard - Access Control", () => {
  // This test needs to run in a non-authenticated context
  // It creates its own fresh browser context without auth state
  test("redirects non-authenticated users to signin", async ({
    browser,
  }, testInfo) => {
    // Skip this test in authenticated project since it tests unauthenticated access
    if (testInfo.project.name.includes("authenticated")) {
      test.skip();
      return;
    }

    // Create a fresh context without auth state
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto("/admin", { timeout: 15000 });
    await page.waitForLoadState("networkidle", { timeout: 10000 });

    // Should redirect to signin OR show signin content
    const url = page.url();
    const isSigninPage = url.includes("signin");
    const hasSigninContent = await page
      .getByText(/sign in/i)
      .isVisible()
      .catch(() => false);

    // Either redirected to signin OR seeing signin prompt
    expect(isSigninPage || hasSigninContent).toBeTruthy();

    await context.close();
  });
});
