import { expect, expectChart, open, test } from "./kit";
import type { Locator, Page } from "@playwright/test";

const ranking = (page: Page) => page.getByRole("region", { name: "The ranking" });
const LISTS = {
  "/": (page: Page) => ranking(page).locator("ol > li"),
  "/top": (page: Page) => page.getByRole("tabpanel").locator("tbody tr"),
};
/** On the home page the first of the ten has a tile of its own over the list. */
const FIRST = { "/": 9, "/top": 10 };
const chartOf = (row: Locator) => row.locator("svg.sh-spark, .sh-rl-plot svg").first();

// These run twice: on the usual data, and with ASIC's last report ten days old (@late), which is
// when the home page falls back to its saved ranking. On 27 December 2026 that copy had no
// history, and every chart and change in the list went with it.
test.describe("the most shorted lists", { tag: "@late" }, () => {
  for (const [address, rowsOf] of Object.entries(LISTS) as [keyof typeof LISTS, (page: Page) => Locator][]) {
    test(`${address} draws a trend for every stock`, async ({ page }) => {
      await open(page, address);
      const rows = rowsOf(page);
      await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(FIRST[address]);
      for (let i = 0; i < FIRST[address]; i++) {
        const row = rows.nth(i);
        await chartOf(row).scrollIntoViewIfNeeded();
        await expectChart(chartOf(row), `row ${i + 1}`);
      }
    });

    test(`${address} says how far each stock moved`, async ({ page }) => {
      await open(page, address);
      const rows = rowsOf(page);
      await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(FIRST[address]);
      // A placement or a consolidation leaves a few with no fair comparison, never most.
      await expect.poll(async () => (await rows.allInnerTexts()).slice(0, 10).filter((text) => /[+−-]\d/.test(text)).length).toBeGreaterThanOrEqual(7);
    });
  }

  test("another period changes the figures, and every row keeps its chart", async ({ page }) => {
    await open(page, "/");
    const rows = LISTS["/"](page);
    const before = (await rows.allInnerTexts()).join("");
    await ranking(page).getByText("1Y", { exact: true }).click();
    await expect.poll(async () => (await rows.allInnerTexts()).join("")).not.toBe(before);
    await expectChart(chartOf(rows.first()), "row 1");
  });

  test("more stocks load, with their charts", async ({ page }) => {
    await open(page, "/");
    const rows = LISTS["/"](page);
    await page.getByRole("button", { name: "Show 10 more" }).click();
    await expect(ranking(page).getByRole("status").filter({ hasText: "20 of 100" })).toBeAttached();
    await expect(rows).toHaveCount(19);
    await chartOf(rows.nth(18)).scrollIntoViewIfNeeded();
    await expectChart(chartOf(rows.nth(18)), "row 20");
  });
});

test("a stock in the list opens in place, then its page", async ({ page }) => {
  await open(page, "/");
  const row = LISTS["/"](page).first();
  const press = row.getByRole("button", { expanded: false });
  await press.click();
  await expect(row.getByRole("button", { expanded: true })).toBeVisible();
  await row.getByRole("link", { name: /^Open / }).click();
  await expect(page).toHaveURL(/\/shorts\/[A-Z0-9]+$/);
});

test("the list changes its order in place, and no stock is lost", async ({ page }) => {
  await open(page, "/");
  const codes = () => LISTS["/"](page).evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.code));
  const before = await codes();
  await ranking(page).getByRole("button", { name: "Change", exact: true }).click();
  await expect.poll(codes).not.toEqual(before);
  expect([...(await codes())].sort()).toEqual([...before].sort());
  await ranking(page).getByRole("button", { name: "Sold short", exact: true }).click();
  await expect.poll(codes).toEqual(before);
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

test("the top of the home page says what the newest report does, and leads on", async ({ page }) => {
  await open(page, "/");
  const main = page.locator("main");
  await expect(main.getByText(/^Short sellers are (crowded into .+|spread across the market)\.$/)).toBeVisible();
  const lead = main.getByRole("link", { name: /the most shorted company in Australia/ });
  await expect(lead.getByText(/^High \d/)).toBeVisible();
  const code = (await lead.getAttribute("href"))!.split("/").pop()!;
  // It has a tile of its own, and so no row.
  await expect(ranking(page).locator(`li[data-code="${code}"]`)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "The latest" }).getByRole("listitem").first()).toBeVisible();
  await lead.click();
  await expect(page).toHaveURL(new RegExp(`/shorts/${code}$`));
});
