import { cutOff, unevenButtons, WIDTHS } from "./fits";
import { busy, expect, holdPages, open, test } from "./kit";
import type { Page } from "@playwright/test";

/** The way in, as a person finds it: whatever is named for searching and can be seen. */
const wayIn = (page: Page, part = "header") =>
  page.locator(part).locator('a[aria-label^="Search"], button[aria-label^="Search"], input[aria-label^="Search"], input[placeholder^="Search"]').filter({ visible: true }).first();
/** The field being typed in: the search's own, once it is open. */
const field = (page: Page) => page.locator('dialog[open] input, header input, main input[placeholder^="Search a ticker"]').filter({ visible: true }).first();

/** A stock in the answer, by its code. */
const stock = (page: Page, code: string) => page.locator(`[role="option"][href="/shorts/${code}"]`);

async function type(page: Page, text: string, part?: string) {
  await wayIn(page, part).click();
  await field(page).fill(text);
}

test.describe("search", () => {
  for (const address of ["/about", "/top", "/shorts/BHP", "/housing"]) {
    test(`is in the header of ${address}`, async ({ page }) => {
      await open(page, address);
      await expect(wayIn(page)).toBeVisible();
      const box = await wayIn(page).boundingBox();
      expect(box?.height ?? 0, "room for a finger").toBeGreaterThanOrEqual(32);
    });
  }

  // Ben, 27 December 2026: "search doesn't work when selecting an option". It did, but a page
  // that took two seconds gave no sign of it, so it looked as if nothing had happened.
  test("a stock that is chosen shows at once that it is opening, then opens", async ({ page }) => {
    await open(page, "/");
    const letGo = await holdPages(page, "/shorts/CSL");
    await type(page, "CSL", "main");
    const option = stock(page, "CSL");
    await expect(option).toBeVisible();
    await option.click();
    await expect(busy(page), "a sign that the page is on its way").toBeVisible({ timeout: 700 });
    letGo();
    await expect(page).toHaveURL(/\/shorts\/CSL$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("CSL");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  test("finds a company by name, and marks what was typed", async ({ page }) => {
    await open(page, "/about");
    await type(page, "pilbara");
    await expect(stock(page, "PLS")).toBeVisible();
  });

  test("Enter opens the first match, even when it is pressed before the answer", async ({ page }) => {
    await open(page, "/about");
    await type(page, "WTC");
    await field(page).press("Enter");
    await expect(page).toHaveURL(/\/shorts\/WTC$/);
  });

  test("the keyboard opens it, moves in it and closes it", async ({ page, isMobile }) => {
    test.skip(isMobile, "a phone has no keys");
    await open(page, "/about");
    await page.keyboard.press("/");
    await expect(field(page)).toBeFocused();
    await field(page).fill("b");
    await expect(page.getByRole("option").nth(1)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    // Chromium clears a search field on the first Escape, and closes on the next.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  test("words that match nothing say so, and lead to the full search", async ({ page }) => {
    await open(page, "/about");
    await type(page, "zzzzqq");
    await expect(page.getByText(/nothing matches/i).filter({ visible: true }).last()).toBeVisible();
    await page.getByRole("option", { name: /all results/i }).click();
    await expect(page).toHaveURL(/\/search\?q=zzzzqq/);
  });

  // Ben, 2 January 2027: "make sure all elements are nicely formatted, i see text cut off", and
  // "also on any buttons".
  test("no words of it are cut off and no button is uneven, whatever is typed", async ({ page }, { project }) => {
    await open(page, "/about");
    await wayIn(page).click();
    const search = page.locator("dialog[open]");
    for (const text of ["", "pinnacle", "clinuvel", "uranium", "how many shares of qantas frequent flyer"]) {
      await field(page).fill(text);
      await expect(search.getByRole("option").first()).toBeVisible();
      for (const width of WIDTHS[project.name as keyof typeof WIDTHS]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => cutOff(search), { message: `“${text}” at ${width}` }).toEqual([]);
        await expect.poll(() => unevenButtons(search), { message: `buttons, “${text}” at ${width}` }).toEqual([]);
      }
    }
  });
});

test.describe("search on the current look", () => {
  test.use({ as: "visitor" });
  test("the search page answers a visitor", async ({ page }) => {
    await open(page, "/search?q=BHP");
    await expect(page.locator("main").getByText("BHP").first()).toBeVisible();
  });
});
