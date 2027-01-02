import { cutOff, unevenButtons, WIDTHS } from "./fits";
import { expect, expectChart, open, test } from "./kit";
import type { Locator, Page } from "@playwright/test";

const explorer = (page: Page) => page.getByRole("region", { name: "Australia’s most shorted stocks" });
const LISTS = {
  "/": (page: Page) => explorer(page).locator("ol > li"),
  "/top": (page: Page) => page.getByRole("tabpanel").locator("tbody tr"),
};
const FIRST = 10;
const chartOf = (row: Locator) => row.locator("svg.sh-spark, .sh-ex-spark svg").first();
/** A choice of the explorer: a button on a computer, and the phone's own list on a phone. */
const choose = async (page: Page, list: "Order" | "Industry" | "Period", label: string | RegExp) => {
  const menu = explorer(page).getByRole("combobox", { name: list });
  if (await menu.isVisible()) {
    const option = menu.locator("option").filter({ hasText: label }).first();
    await menu.selectOption(await option.getAttribute("value"));
  } else {
    await explorer(page).getByRole(list === "Industry" ? "button" : "radio", { name: label }).first().click();
  }
};

// These run twice: on the usual data, and with ASIC's last report ten days old (@late), which is
// when the home page falls back to its saved ranking. On 27 December 2026 that copy had no
// history, and every chart and change in the list went with it.
test.describe("the most shorted lists", { tag: "@late" }, () => {
  for (const [address, rowsOf] of Object.entries(LISTS) as [keyof typeof LISTS, (page: Page) => Locator][]) {
    test(`${address} draws a trend for every stock`, async ({ page }) => {
      await open(page, address);
      const rows = rowsOf(page);
      await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(FIRST);
      for (let i = 0; i < FIRST; i++) {
        const row = rows.nth(i);
        await chartOf(row).scrollIntoViewIfNeeded();
        await expectChart(chartOf(row), `row ${i + 1}`);
      }
    });

    test(`${address} says how far each stock moved`, async ({ page }) => {
      await open(page, address);
      const rows = rowsOf(page);
      await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(FIRST);
      // A placement or a consolidation leaves a few with no fair comparison, never most.
      await expect.poll(async () => (await rows.allInnerTexts()).slice(0, 10).filter((text) => /[+−-]\d/.test(text)).length).toBeGreaterThanOrEqual(7);
    });
  }

  test("another period changes the figures, and every row keeps its chart", async ({ page }) => {
    await open(page, "/");
    const rows = LISTS["/"](page);
    const before = (await rows.allInnerTexts()).join("");
    await choose(page, "Period", "1Y");
    await expect.poll(async () => (await rows.allInnerTexts()).join("")).not.toBe(before);
    await expectChart(chartOf(rows.first()), "row 1");
  });

  test("more stocks load, with their charts", async ({ page }) => {
    await open(page, "/");
    const rows = LISTS["/"](page);
    await page.getByRole("button", { name: "Show 10 more" }).click();
    await expect(rows).toHaveCount(20);
    await chartOf(rows.nth(19)).scrollIntoViewIfNeeded();
    await expectChart(chartOf(rows.nth(19)), "row 20");
  });
});

// Ben, 2 January 2027: "make it an infinite scroll effect on the rows after the first click".
test("after the first press more stocks come with the scrolling, to the end of the list", async ({ page }) => {
  await open(page, "/");
  const rows = LISTS["/"](page);
  const main = explorer(page);
  const more = main.getByRole("button", { name: /^Show \d+ more$/ });
  const down = (by: number) => page.evaluate((top) => window.scrollBy({ top, behavior: "instant" }), by);
  await expect(rows).toHaveCount(FIRST);
  // Before the press, the end of the list is the end of it.
  await more.scrollIntoViewIfNeeded();
  await down(200);
  await down(-200);
  await expect(rows).toHaveCount(FIRST);
  await more.click();
  await expect(rows).toHaveCount(20);
  // A row stays where it is as others come under it.
  await rows.nth(18).scrollIntoViewIfNeeded();
  await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(30);
  const before = (await rows.nth(18).boundingBox())!.y;
  await down(40);
  await expect.poll(async () => Math.round(before - (await rows.nth(18).boundingBox())!.y)).toBe(40);
  await expect
    .poll(
      async () => {
        await down(500);
        return more.count();
      },
      { intervals: [60], timeout: 20_000 },
    )
    .toBe(0);
  const all = await rows.count();
  expect(all).toBeGreaterThan(50);
  await expect(main.getByText(`${all} of ${all} shown`)).toBeAttached();
  await chartOf(rows.last()).scrollIntoViewIfNeeded();
  await expectChart(chartOf(rows.last()), "the last row");
  // What follows the list can be reached, and another order starts it again.
  await page.getByRole("contentinfo").scrollIntoViewIfNeeded();
  await expect(rows).toHaveCount(all);
  await choose(page, "Order", "Added most");
  await expect(rows).toHaveCount(FIRST);
});

test("a company is chosen in the list, then its page opens", async ({ page }) => {
  await open(page, "/");
  const row = LISTS["/"](page).nth(2);
  const press = row.getByRole("button", { pressed: false }).first();
  const name = (await press.getAttribute("aria-label"))!.split(",")[0]!;
  await press.click();
  const card = explorer(page).getByRole("region", { name, exact: true });
  await expect(card).toBeVisible();
  await expect(card.getByRole("img")).toBeVisible();
  await card.getByRole("link", { name: /^Open / }).click();
  await expect(page).toHaveURL(/\/shorts\/[A-Z0-9]+$/);
});

test("the headline answers what is asked, and the same companies are seen four ways", async ({ page }) => {
  await open(page, "/");
  const main = explorer(page);
  await expect(main.getByText(/^Short sellers are (crowded into .+|spread across the market)\.$/)).toBeVisible();
  await choose(page, "Order", "Added most");
  await expect(main.getByText(/ added most, from \d+\.\d\d% to \d+\.\d\d%\.$/)).toBeVisible();
  await choose(page, "Order", "Most shorted");
  for (const [view, mark] of [["Treemap", ".sh-ex-tile"], ["Field", ".sh-ex-dot"], ["Lines", ".sh-ex-end"]] as const) {
    await main.getByRole("button", { name: view, exact: true }).click();
    await expect.poll(() => main.locator(mark).count()).toBeGreaterThanOrEqual(10);
  }
  await main.getByRole("button", { name: "Ladder", exact: true }).click();
  await expect(LISTS["/"](page)).toHaveCount(FIRST);
  await expect(page.getByRole("region", { name: "The latest" }).getByRole("listitem").first()).toBeVisible();
});

// Ben, 2 January 2027: "make sure all elements are nicely formatted, i see text cut off", and
// "also on any buttons".
test("no words of the explorer are cut off and no button is uneven, in any view or width", async ({ page }, { project }) => {
  await open(page, "/");
  await page.getByRole("button", { name: "Show 10 more" }).click();
  await expect(LISTS["/"](page)).toHaveCount(20);
  for (const width of WIDTHS[project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 900 });
    for (const view of ["Ladder", "Treemap", "Field", "Lines"]) {
      await explorer(page).getByRole("button", { name: view, exact: true }).click();
      await expect(explorer(page).locator(".sh-ex-row, .sh-ex-tile, .sh-ex-dot, .sh-ex-end").first()).toBeVisible();
      await expect.poll(() => cutOff(explorer(page)), { message: `${view} at ${width}` }).toEqual([]);
      await expect.poll(() => unevenButtons(explorer(page)), { message: `buttons, ${view} at ${width}` }).toEqual([]);
    }
  }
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
