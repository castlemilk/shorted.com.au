// The figure box on every page that has one, close up: phone and computer, light and dark.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, KEY, open, OUT, session, settle, SITE, watch } from "./kit.mjs";
const PAGES = ["/", "/shorts", "/top", "/market", "/market/2026-12-11", "/statistics", "/scans/heavily-shorted", "/themes/lithium", "/pulse/digest", "/pulse/divergence", "/industry/materials", "/industry/banks", "/shorts/BHP", "/housing", "/housing/vic", "/housing/vic/werribee-3030", "/housing/capitals/greater-sydney", "/price-drops", "/economy", "/economy/vic", "/ownership", "/ownership/funds/VAS", "/politicians", "/about", "/reports", "/strategies/canslim", "/strategies/canslim/backtest", "/strategies/short-backtest", "/calculators"];
const dir = join(OUT, "kpi"); mkdirSync(dir, { recursive: true });
const rows = []; const browser = await chromium.launch();
await Promise.all([["phone", "light"], ["small", "dark"], ["desktop", "light"], ["desktop", "dark"]].map(async ([size, theme]) => {
  for (const [path, who] of [...PAGES.map((p) => [p]), ["/portfolio", session]]) {
    const context = await open(browser, { size, theme, session: who, sharp: 2 }); const page = await context.newPage(); const seen = watch(page);
    try {
      const answer = await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 }); await settle(page);
      const strips = page.locator(".sh-figs"); const found = [];
      for (let i = 0; i < Math.min(await strips.count(), 2); i++) {
        const strip = strips.nth(i); if (!(await strip.isVisible())) continue;
        found.push(await strip.evaluate((e) => ({
          label: e.getAttribute("aria-label"), width: e.clientWidth, height: e.clientHeight,
          // What is wider than its tile, and how much of each name and line is left.
          past: [...e.querySelectorAll(".sh-fig")].filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent.slice(0, 50)),
          cut: [...e.querySelectorAll(".sh-fig-label, .sh-fig-num, .sh-fig-name > span, .sh-fig-sub > span:last-child")].filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => `${t.textContent.slice(0, 40)} ${t.clientWidth}/${t.scrollWidth}`),
          trends: [...e.querySelectorAll(".sh-fig-trend")].map((t) => Math.round(t.getBoundingClientRect().width)),
          logos: [...e.querySelectorAll("img")].map((i) => `${i.currentSrc.split("/").pop().split("?")[0]} ${i.naturalWidth}`),
        })));
        await strip.scrollIntoViewIfNeeded(); await page.waitForTimeout(250);
        await strip.screenshot({ path: join(dir, `${size}-${theme}-${who ? "member-" : ""}${KEY(path)}${i || ""}.png`) });
      }
      if (size === "desktop" && path === "/shorts") {
        const link = page.locator(".sh-fig--link").nth(1); await link.hover(); await page.waitForTimeout(400);
        await strips.first().screenshot({ path: join(dir, `${size}-${theme}-shorts-hover.png`) });
        await link.focus(); await page.keyboard.press("Tab"); await page.mouse.move(5, 5); await page.waitForTimeout(400);
        await strips.first().screenshot({ path: join(dir, `${size}-${theme}-shorts-focus.png`) });
      }
      rows.push({ size, theme, path, status: answer?.status(), found, errors: seen.errors.slice(0, 2) });
    } catch (error) { rows.push({ size, theme, path, broke: String(error.message).slice(0, 160) }); }
    await context.close();
  }
}));
writeFileSync(join(OUT, "kpi.json"), JSON.stringify(rows, null, 1)); console.log("kpi", rows.length);
await browser.close();
