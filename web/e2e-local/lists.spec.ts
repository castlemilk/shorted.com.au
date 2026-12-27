import { expect, expectChart, open, test } from "./kit";
import type { Locator, Page } from "@playwright/test";

const LISTS = {
  "/": (page: Page) => page.getByRole("region", { name: "Ranked list" }).getByRole("listitem"),
  "/top": (page: Page) => page.getByRole("tabpanel").locator("tbody tr"),
};
const chartOf = (row: Locator) => row.locator("svg.sh-spark");

// These run twice: on the usual data, and with ASIC's last report ten days old (@late), which is
// when the home page falls back to its saved ranking. On 27 December 2026 that copy had no
// history, and every chart and change in the list went with it.
test.describe("the most shorted lists", { tag: "@late" }, () => {
  for (const [address, rowsOf] of Object.entries(LISTS)) {
    test(`${address} draws a trend for every stock`, async ({ page }) => {
      await open(page, address);
      const rows = rowsOf(page);
      await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(10);
      for (let i = 0; i < 10; i++) {
        const row = rows.nth(i);
        await row.scrollIntoViewIfNeeded();
        await expectChart(chartOf(row), `row ${i + 1}`);
      }
    });

    test(`${address} says how far each stock moved`, async ({ page }) => {
      await open(page, address);
      const rows = rowsOf(page);
      await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(10);
      // A placement or a consolidation leaves a few with no fair comparison, never most.
      await expect.poll(async () => (await rows.allInnerTexts()).slice(0, 10).filter((text) => /[+−-]\d/.test(text)).length).toBeGreaterThanOrEqual(7);
    });
  }

  test("another period changes the figures, and every row keeps its chart", async ({ page }) => {
    await open(page, "/");
    const rows = LISTS["/"](page);
    const before = (await rows.allInnerTexts()).join("");
    await page.getByRole("region", { name: "Ranked list" }).scrollIntoViewIfNeeded();
    await page.locator(".sh-slist").getByText("1Y", { exact: true }).click();
    await expect.poll(async () => (await rows.allInnerTexts()).join("")).not.toBe(before);
    await expectChart(chartOf(rows.first()), "row 1");
  });

  test("more stocks load, with their charts", async ({ page }) => {
    await open(page, "/");
    const rows = LISTS["/"](page);
    const button = page.getByRole("button", { name: /load 10 more/i });
    // A phone has the button. A wide screen has a box that loads as its end comes near.
    if (await button.isVisible()) await button.click();
    else await page.getByRole("region", { name: "Ranked list" }).evaluate((box) => box.scrollTo(0, box.scrollHeight));
    await expect(page.getByText("20 of 100")).toBeVisible();
    await rows.nth(19).scrollIntoViewIfNeeded();
    await expectChart(chartOf(rows.nth(19)), "row 20");
  });
});

test("a stock in the list opens its page", async ({ page }) => {
  await open(page, "/");
  await LISTS["/"](page).first().getByRole("link").click();
  await expect(page).toHaveURL(/\/shorts\/[A-Z0-9]+$/);
});

test("the top list finds a stock and turns into a map and back", async ({ page }) => {
  await open(page, "/top");
  const rows = LISTS["/top"](page);
  await page.getByPlaceholder("Code or company").fill("PLS");
  await expect(rows).toHaveCount(1);
  await page.getByPlaceholder("Code or company").fill("nothing like this");
  await expect(page.getByText(/no stock in the list matches/i)).toBeVisible();
  await page.getByPlaceholder("Code or company").fill("");
  await page.locator("main").getByText("Map", { exact: true }).click();
  await expect(rows).toHaveCount(0);
});
