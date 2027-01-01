import { expect, open, stack, test } from "./kit";
import type { Page } from "@playwright/test";

// What a member keeps is one set, shared by the phone and the computer: one test at a time, each
// from the same start.
test.describe.configure({ mode: "serial" });
test.describe("what a member keeps", { tag: "@alone" }, () => {
  test.beforeEach(async () => { await stack({ reset: true }); });
  test.afterAll(async () => { await stack({ reset: true }); });

  const actions = (page: Page) => page.locator("main").getByRole("button", { name: /^Share/ }).first().locator("..");

  // Ben, 27 December 2026: "set alert should just be a little icon button, next to share and
  // favourite". It was a wide button in a row of its own.
  test("a stock has alert, share and favourite as three small buttons in a row", async ({ page }) => {
    await open(page, "/shorts/BHP");
    const boxes = [];
    for (const name of [/alert/i, /^share/i, /favourite/i]) {
      const control = actions(page).locator("a, button").and(page.locator("[aria-label]")).filter({ visible: true }).and(page.getByLabel(name)).first();
      await expect(control).toBeVisible();
      boxes.push((await control.boundingBox())!);
    }
    for (const { width, height } of boxes) {
      expect(width).toBeLessThanOrEqual(48);
      expect(height).toBeGreaterThanOrEqual(32);
    }
    expect(Math.max(...boxes.map(({ y }) => y)) - Math.min(...boxes.map(({ y }) => y)), "one row").toBeLessThan(6);
  });

  test("a favourite is kept", async ({ page }) => {
    await open(page, "/shorts/WTC");
    const star = page.getByRole("button", { name: /favourite/i }).first();
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await star.click();
    await expect(star).toHaveAttribute("aria-pressed", "true");
    // The star fills before the save is done, so the page is opened again until the save shows.
    // Waiting for the save's own request instead once ran out on CI, with the star already on.
    await expect(async () => {
      await open(page, "/shorts/WTC");
      await expect(star).toHaveAttribute("aria-pressed", "true", { timeout: 4_000 });
    }).toPass({ timeout: 30_000 });
  });

  test("an alert set from a stock is saved, paused and deleted", async ({ page }) => {
    await open(page, "/shorts/WTC");
    await page.locator("main").getByLabel(/alert/i).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/alerts/);
    await expect(page.getByLabel("Stock", { exact: true })).toHaveValue("WTC");
    await page.getByRole("button", { name: /^(create|save|set)\b.*alert/i }).click();
    await expect(page.getByText("Stock alert saved")).toBeVisible();

    await page.getByRole("button", { name: /^Pause .*WTC/ }).click();
    await expect(page.getByRole("button", { name: /^Resume .*WTC/ })).toBeVisible();
    await page.getByRole("button", { name: /^Delete .*WTC/ }).click();
    await page.getByRole("button", { name: "Delete alert" }).click();
    await expect(page.getByRole("button", { name: /^Delete .*WTC/ })).toHaveCount(0);
  });

  // Ben, 1 January 2027: alerts should have "search for stockcodes". The field took a code only, and
  // said that there was no such stock after the alert was sent.
  test("an alert finds its stock by the company's name", async ({ page }, { project }) => {
    await open(page, "/alerts");
    const field = page.getByRole("combobox", { name: "Stock" });
    if (project.name === "phone") await field.tap();
    else await field.click();
    await page.keyboard.type("pilbara");
    const option = page.getByRole("listbox", { name: "Matching stocks" }).getByRole("option").first();
    await expect(option).toContainText("PLS");
    // All of it can be seen and pressed: nothing cuts the list off or lies over it.
    const [list, screen] = [(await page.getByRole("listbox", { name: "Matching stocks" }).boundingBox())!, page.viewportSize()!];
    expect(list.x).toBeGreaterThanOrEqual(0);
    expect(list.x + list.width).toBeLessThanOrEqual(screen.width);
    if (project.name === "phone") await option.tap();
    else await page.keyboard.press("Enter");
    await expect(field).toHaveValue("PLS");
    await expect(page.getByText("Stock alert saved")).toHaveCount(0);
    await expect(page.locator("main")).toContainText("Tell me when PLS goes above");
    await page.getByRole("button", { name: "Save alert" }).click();
    await expect(page.getByText("Stock alert saved")).toBeVisible();
    // The test member already has an alert on PLS, above 15%, so the new one is told by its level.
    await expect(page.getByRole("button", { name: "Pause Short interest above 5%, PLS" })).toBeVisible();
  });

  test("the portfolio shows what is held, and lets go of a stock", async ({ page }) => {
    await open(page, "/portfolio");
    const row = page.locator("main tbody tr").filter({ hasText: "BHP" }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText(/\$/);
    await expect(page.locator("main")).not.toContainText(/NaN|undefined|Infinity/);
    page.on("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Remove ZIP from the portfolio" }).click();
    await expect(page.locator("main tbody tr").filter({ hasText: "ZIP" })).toHaveCount(0);
  });
});

test.describe("a visitor", () => {
  test.use({ as: "visitor" });
  for (const address of ["/portfolio", "/alerts"]) {
    test(`${address} asks for a sign-in and does not break`, async ({ page }) => {
      await open(page, address);
      await expect(page.locator("body")).toContainText(/sign in/i);
    });
  }
});

test.describe("a new member with nothing saved", () => {
  test.use({ as: "free" });
  test("the portfolio opens empty, not broken", async ({ page }) => {
    await open(page, "/portfolio");
    await expect(page.locator("main")).toContainText(/empty|add/i);
    await expect(page.locator("main")).not.toContainText(/NaN|undefined|did not load/);
  });
});
