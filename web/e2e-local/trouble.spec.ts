import { expect, open, stack, test } from "./kit";

// The API fails or is slow for everyone while one of these runs, so they run alone.
test.describe.configure({ mode: "serial" });
test.describe("when the API is in trouble", { tag: "@alone" }, () => {
  test.afterEach(async () => { await stack({ conditions: [] }); });

  test("a period that does not load says so, and loads on a second try", async ({ page, faults }) => {
    faults.allow(/^5\d\d /);
    await open(page, "/");
    await stack({ conditions: [{ where: "api", status: 503 }] });
    const list = page.getByRole("region", { name: "Australia’s most shorted stocks" });
    const menu = list.getByRole("combobox", { name: "Period" });
    if (await menu.isVisible()) await menu.selectOption("2y");
    else await list.getByRole("radio", { name: "2Y" }).click();
    const missed = list.getByText("2Y did not load.");
    await expect(missed).toBeVisible({ timeout: 30_000 });
    // Beside the picker that was pressed, and not under the last row.
    await expect(missed).toBeInViewport();
    await stack({ conditions: [] });
    await list.getByRole("button", { name: "Try again" }).click();
    await expect(missed).toHaveCount(0);
    await expect(list.locator("ol > li").first()).toBeVisible();
  });

  test("a stock whose details fail still opens", async ({ page, faults }, info) => {
    faults.allow(/^5\d\d /);
    await stack({ conditions: [{ where: "api", match: "GetStockDetails", status: 503 }, { where: "api", match: "stock-details", status: 503 }] });
    // One no other test opens, so no copy of the page is kept yet.
    const code = info.project.name === "phone" ? "SUN" : "QBE";
    await open(page, `/shorts/${code}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(code);
    await expect(page.locator("main")).not.toContainText(/NaN|undefined/);
  });

  test("a slow API shows the page's frame while it waits", async ({ page }, info) => {
    await stack({ conditions: [{ where: "api", delayMs: 1500 }] });
    const code = info.project.name === "phone" ? "TLS" : "WES";
    await page.goto(`/shorts/${code}`, { waitUntil: "commit" });
    await expect(page.locator("main")).toContainText(code, { timeout: 30_000 });
  });
});
