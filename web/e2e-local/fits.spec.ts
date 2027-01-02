import { cutOff, unevenButtons, WIDTHS } from "./fits";
import { expect, open, test } from "./kit";

// Ben, 2 January 2027: "make sure all elements are nicely formatted, i see text cut off", and
// "also on any buttons".
for (const [what, address] of [["before a choice", "/alerts"], ["for a company with a long name", "/alerts?stock=PNI"], ["for an industry", "/alerts?industry=uranium"]] as const) {
  test(`no words of the alerts page are cut off and no button is uneven ${what}`, async ({ page }, { project }) => {
    await open(page, address);
    const alerts = page.locator(".sh-al");
    await expect(alerts.locator("#your-alerts").getByRole("switch").first()).toBeVisible();
    for (const width of WIDTHS[project.name as keyof typeof WIDTHS]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => cutOff(alerts), { message: `${address} at ${width}` }).toEqual([]);
      await expect.poll(() => unevenButtons(alerts), { message: `buttons, ${address} at ${width}` }).toEqual([]);
    }
  });
}
