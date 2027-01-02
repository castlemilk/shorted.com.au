import fs from "node:fs";
import { test } from "@playwright/test";

// Temporary: the ladder's rows coming with a real wheel or key, at a computer's and a phone's width.
const DIR = "tests/visual/__screenshots__";
for (const [width, id, by] of [
  [1440, "uplift-home--light", "wheel"],
  [1440, "uplift-home--light", "keys"],
  [390, "uplift-home--dark", "wheel"],
  [360, "uplift-home--light", "wheel"],
] as const) {
  test(`Uplift scroll ${width} ${by}`, async ({ browser }) => {
    const notes: string[] = [];
    const page = await browser.newPage({ viewport: { width, height: 900 }, baseURL: "http://localhost:6007" });
    try {
      await page.addInitScript("globalThis.__name ??= (value) => value");
      await page.goto(`/iframe.html?id=${id}&viewMode=story`);
      const rows = page.locator(".sh-ex-ladder ol > li");
      await rows.first().waitFor({ timeout: 20_000 });
      await page.evaluate(() => document.fonts.ready);
      const more = page.getByRole("button", { name: /^Show \d+ more$/ });
      notes.push(`start ${await rows.count()}`);
      await more.scrollIntoViewIfNeeded();
      await page.mouse.move(width / 3, 500);
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(200);
      notes.push(`before the press, scrolled: ${await rows.count()}`);
      if (by === "keys") {
        await more.focus();
        await page.keyboard.press("Enter");
        await page.waitForTimeout(200);
        notes.push(`Enter: ${await rows.count()}, focus on ${await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent)}`);
        for (let i = 0; i < 60; i++) { await page.keyboard.press("Tab"); await page.waitForTimeout(90); }
        notes.push(`60 tabs, at a person's speed: ${await rows.count()}, focus on ${await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent)}, in sight ${await page.evaluate(() => { const r = document.activeElement!.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })}`);
      } else {
        await more.click();
        await page.waitForTimeout(200);
        notes.push(`pressed: ${await rows.count()}`);
        let jumps = 0;
        let seen = 0;
        for (let i = 0; i < 120; i++) {
          const before = await page.evaluate(() => ({ y: scrollY, top: document.querySelectorAll(".sh-ex-ladder ol > li")[9]!.getBoundingClientRect().top }));
          await page.mouse.wheel(0, 300);
          await page.waitForTimeout(60);
          const after = await page.evaluate(() => ({ y: scrollY, top: document.querySelectorAll(".sh-ex-ladder ol > li")[9]!.getBoundingClientRect().top, end: document.querySelector(".sh-ex-foot")!.getBoundingClientRect().top, height: innerHeight }));
          if (Math.abs(before.top - after.top - (after.y - before.y)) > 1) { jumps++; notes.push(`jump of ${before.top - after.top - (after.y - before.y)} at ${i}`); }
          if (after.end < after.height && (await more.count())) seen++;
          if (i === 8) await page.screenshot({ path: `${DIR}/scroll-${width}-${by}-middle.png` });
          if (after.y === before.y && (await page.evaluate(() => Math.round(scrollY + innerHeight) >= document.documentElement.scrollHeight - 2))) break;
        }
        notes.push(`scrolled to the foot: ${await rows.count()}, rows that jumped ${jumps}, times the end showed before more came ${seen}, button left ${await more.count()}`);
        notes.push(`foot of the page in sight: ${await page.evaluate(() => Math.round(scrollY + innerHeight) >= document.documentElement.scrollHeight - 2)}`);
        await page.locator(".sh-ex-more").scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
      }
      await page.screenshot({ path: `${DIR}/scroll-${width}-${by}-end.png` });
    } catch (error) {
      notes.push(`FAILED ${String(error).slice(0, 600)}`);
    }
    fs.writeFileSync(`${DIR}/scroll-${width}-${by}.txt`, `${notes.join("\n")}\n`);
    await page.close();
  });
}
