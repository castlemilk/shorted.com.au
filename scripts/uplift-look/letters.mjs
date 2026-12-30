// The home page for a reader whose browser is set to letters half as big again, and twice as big.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, SITE, chromium, measure, open, pause } from "./kit.mjs";
const dir = join(OUT, "letters"); mkdirSync(dir, { recursive: true }); const notes = {};
for (const px of [24, 32]) {
  const browser = await chromium.launch({ args: ["--no-sandbox", `--blink-settings=defaultFontSize=${px}`] });
  for (const [name, viewport] of [["phone", { width: 390, height: 844 }], ["tablet", { width: 820, height: 1100 }], ["desktop", { width: 1440, height: 900 }]]) {
    const context = await open(browser, { size: "desktop", theme: "dark" }); const page = await context.newPage(); await page.setViewportSize(viewport);
    await page.goto(SITE + "/", { waitUntil: "load", timeout: 60000 }); await pause(3000);
    await page.locator(".sh-rk-row").first().click({ position: { x: 90, y: 30 } }); await pause(800);
    notes[`${name}-${px}`] = { root: await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), ...(await measure(page)) };
    await page.screenshot({ path: join(dir, `${name}-${px}.jpg`), type: "jpeg", quality: 86, fullPage: true, clip: { x: 0, y: 0, width: viewport.width, height: 4200 } }); await context.close();
  }
  await browser.close();
}
writeFileSync(join(dir, "notes.json"), JSON.stringify(notes, null, 1)); console.log(JSON.stringify(notes));
