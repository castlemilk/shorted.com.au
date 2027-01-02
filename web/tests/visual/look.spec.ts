import fs from "node:fs";
import { test } from "@playwright/test";
import { cutOff, unevenButtons } from "../../e2e-local/fits";

// Temporary: the new screens at the widths people have, with the two layout tests run on each.
const DIR = "tests/visual/__screenshots__";
const ids = Object.keys(JSON.parse(fs.readFileSync("storybook-static/index.json", "utf8")).entries);
const WANTED = [
  ...["light", "treemap-light", "field-light", "lines-light", "added-most", "treemap-dark"].map((id) => `uplift-home--${id}`),
  ...["choosing-light", "visitor-light", "yours-light"].map((id) => `uplift-alerts--${id}`),
  ...["open-light", "company-light", "industry-dark", "nothing-light"].map((id) => `uplift-search--${id}`),
].filter((id) => ids.includes(id));
for (const id of WANTED) {
  for (const width of [1440, 1280, 1100, 1024, 768, 390, 360]) {
    test(`Uplift look ${id} ${width}`, async ({ browser }) => {
      const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 600, baseURL: "http://localhost:6007" });
      await page.addInitScript("globalThis.__name ??= (value) => value");
      await page.goto(`/iframe.html?id=${id}&viewMode=story`);
      const part = page.locator(id.includes("search") ? "dialog[open], [role=dialog]" : "main").first();
      await part.waitFor({ timeout: 20_000 });
      await page.waitForFunction(() => !document.querySelector('[data-visual-ready="false"]'), undefined, { timeout: 20_000 }).catch(() => undefined);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(900);
      const faults = [...(await cutOff(part)), ...(await unevenButtons(part))];
      const bar = page.locator(".sh-header-inner").first();
      const edge = await bar.evaluate((box) => {
        const last = [...box.querySelectorAll("button, a")].filter((b) => b.checkVisibility()).map((b) => b.getBoundingClientRect().right);
        return box.getBoundingClientRect().right - Math.max(...last);
      });
      if (edge < 3) faults.push(`The bar's last button is ${Math.round(edge)}px from its end`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (wide > 0) faults.push(`The page is ${wide}px too wide`);
      fs.writeFileSync(`${DIR}/look-${id}-${width}.txt`, `${faults.join("\n")}\n`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${DIR}/look-${id}-${width}.png`, fullPage: !id.includes("search") });
      await page.close();
    });
  }
}
