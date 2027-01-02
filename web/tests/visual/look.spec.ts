import { test } from "@playwright/test";

// Temporary: the globe at several widths and after a few presses, to look at. Nothing is compared.
const DIR = "tests/visual/__screenshots__";
for (const width of [1280, 768, 390, 320]) {
  for (const look of ["light", "dark"]) {
    test(`Uplift/Markets look ${width} ${look}`, async ({ browser }) => {
      const page = await browser.newPage({
        viewport: { width, height: width < 600 ? 800 : 900 },
        deviceScaleFactor: width < 600 ? 2 : 1,
        hasTouch: width < 600,
        baseURL: "http://localhost:6007",
      });
      await page.goto(`/iframe.html?id=uplift-markets--globe-${look}&viewMode=story`);
      const card = page.locator(".sh-globe").first();
      await card.waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(900);
      const shot = (name: string) => page.screenshot({ path: `${DIR}/look-${width}-${look}-${name}.png`, fullPage: true });
      await shot("rest");
      // Words past the edge of their box, and anything wider than the page.
      const faults = await page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push(`page is ${document.documentElement.scrollWidth} wide`);
        document.querySelectorAll<HTMLElement>(".sh-globe *").forEach((node) => {
          if (!node.textContent?.trim() || node.closest("select, option") || getComputedStyle(node).display === "inline") return;
          if (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 3)
            out.push(`${node.tagName}.${node.className} ${node.scrollWidth}x${node.scrollHeight} in ${node.clientWidth}x${node.clientHeight}: ${node.textContent.slice(0, 40)}`);
        });
        return out;
      });
      console.log(`LOOK ${width} ${look}: ${faults.length ? faults.join(" | ") : "nothing past an edge"}`);
      if (look === "light" || width === 390) {
        await page.getByRole("button", { name: /^Paladin Energy/ }).first().click();
        await page.waitForTimeout(700);
        await shot("company");
        for (let i = 0; i < 4; i++) await page.getByRole("button", { name: /zoom in|closer/i }).first().click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(500);
        await shot("close");
        await page.keyboard.press("Escape");
        await page.getByText("Level", { exact: true }).first().click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(500);
        await shot("level");
      }
      await page.close();
    });
  }
}
