// What moves, blinks or shuts while the next thing loads. Every answer of the site's own data is
// held back a little, so a wait that a quick machine hides is there to measure and to picture.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, SITE, chromium, open, pause, session } from "./kit.mjs";
const NAME = process.env.LOOK_NAME ?? "", dir = join(OUT, "steady"); mkdirSync(dir, { recursive: true });
const notes = []; const note = (name, value) => { notes.push({ name: NAME + name, ...value }); console.log(JSON.stringify(notes.at(-1))); writeFileSync(join(dir, `${NAME}notes.json`), JSON.stringify(notes, null, 1)); };
let hold = 0;
const go = async (page, path) => { await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 }); await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {}); await pause(500); };
const shot = (page, name) => page.screenshot({ path: join(dir, `${NAME}${name}.png`) });
const startShifts = (page) => page.evaluate(() => { window.__s = []; window.__o?.disconnect(); window.__o = new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__s.push([+e.value.toFixed(4), e.hadRecentInput, ...e.sources.slice(0, 2).map((s) => { const n = s.node; return `${n?.nodeName?.toLowerCase()}.${String(n?.className?.baseVal ?? n?.className ?? "").slice(0, 40)} ${Math.round(s.previousRect.y)}>${Math.round(s.currentRect.y)}`; })]); }); window.__o.observe({ type: "layout-shift", buffered: false }); });
const shifts = (page) => page.evaluate(() => window.__s);
const heights = async (page, selector, ms) => { const seen = []; const until = Date.now() + ms; while (Date.now() < until) { const h = await page.evaluate((s) => Math.round(document.querySelector(s)?.getBoundingClientRect().height ?? -1), selector); if (seen.at(-1) !== h) seen.push(h); await pause(25); } return seen; };
async function scene(name, run) { try { await run(); } catch (e) { note(name, { broke: String(e.message).slice(0, 240) }); } }

const browser = await chromium.launch({ args: ["--no-sandbox"] });
for (const [size, theme] of [["phone", "light"], ["desktop", "dark"]]) {
  const context = await open(browser, { size, theme, session }); const page = await context.newPage(); page.setDefaultTimeout(8000);
  await context.route((url) => url.hostname === "localhost" && (url.port === "9092" || /^\/(api|shorts\.|stocks\.|marketdata)/.test(url.pathname)), async (route) => { if (hold) await pause(hold); await route.continue().catch(() => {}); });

  for (const by of [0, 290, 1500]) await scene(`${size}-open-from-${by}`, async () => {
    await go(page, "/top");
    await page.evaluate((y) => scrollTo(0, y), by); await pause(250);
    const spot = await page.evaluate(() => { const a = [...document.querySelectorAll('main a[href^="/shorts/"]')].find((e) => { const b = e.getBoundingClientRect(); return b.width && b.top > 90 && b.bottom < innerHeight - 90; }); a?.setAttribute("data-go", ""); return a?.getAttribute("href"); });
    if (!spot) return note(`${size}-open-from-${by}`, { none: true });
    await page.locator("[data-go]").first().click({ position: { x: 4, y: 4 } }); await page.waitForURL("**" + spot + "*", { timeout: 20000 }); await pause(1500);
    note(`${size}-open-from-${by}`, { spot, was: by, y: await page.evaluate(() => scrollY) }); await shot(page, `${size}-open-from-${by}`);
    await page.goBack(); await page.waitForURL("**/top*"); await pause(1500);
    note(`${size}-back-to-${by}`, { y: await page.evaluate(() => scrollY) });
    await page.goForward(); await pause(1500); await page.evaluate(() => scrollTo(0, 500)); await pause(200);
    const tab = page.locator('nav a[href*="/short-interest"]').first(); if (await tab.count()) { await tab.click(); await pause(2000); note(`${size}-tab-from-500`, { y: await page.evaluate(() => scrollY) }); }
  });
  if (NAME) { await context.close(); continue; }

  await scene(`${size}-period`, async () => {
    hold = 900; await page.goto(SITE + "/shorts/BHP", { waitUntil: "commit" }); await page.waitForSelector("main"); await startShifts(page); await pause(5500);
    note(`${size}-first-draw`, { shifts: await shifts(page) }); await page.locator(".sh-scp").scrollIntoViewIfNeeded(); await pause(300); await startShifts(page);
    const box = heights(page, ".sh-scp-plot", 3500); await page.locator(".sh-scp .sh-range button:not(.is-active), .sh-scp [role=radio]").first().click(); await pause(350); await shot(page, `${size}-period-wait`);
    note(`${size}-period`, { heights: await box, shifts: await shifts(page) }); await shot(page, `${size}-period-done`);
  });
  await scene(`${size}-search`, async () => {
    hold = 700; await go(page, "/top"); await page.keyboard.press("/"); await pause(400);
    const box = heights(page, ".sh-find-box", 5000); await page.keyboard.type("b"); await pause(200); await shot(page, `${size}-search-wait`); await pause(1100); await page.keyboard.type("h"); await pause(1300); await page.keyboard.type("p"); await pause(1300);
    note(`${size}-search`, { heights: await box }); await shot(page, `${size}-search-done`); await page.keyboard.press("Escape");
  });
  await scene(`${size}-battle`, async () => {
    hold = 900; await go(page, "/battlegrounds"); const at = () => page.evaluate(() => Math.round(document.querySelector("section.sh-chartcard, main section:nth-of-type(2)")?.getBoundingClientRect().y ?? -1)); await startShifts(page);
    const places = [await at()]; await page.locator("#battle-divergence").click(); await pause(300); places.push(await at()); await shot(page, `${size}-battle-wait`); await pause(1800); places.push(await at());
    note(`${size}-battle`, { places, shifts: await shifts(page) });
  });
  if (size === "desktop") await scene("menu", async () => {
    hold = 0; await go(page, "/top");
    await context.route((url) => url.pathname.includes("/menu/"), async (route) => { await pause(500); await route.continue().catch(() => {}); });
    await page.locator(".sh-nav-trigger").first().hover(); await pause(1200);
    for (const n of [1, 2]) { await page.locator(".sh-menu:not([hidden]) .sh-menu-item").nth(n).hover(); await pause(150); await shot(page, `menu-${n}-wait`); await pause(900); await shot(page, `menu-${n}-done`); }
  });
  await scene(`${size}-tiles`, async () => {
    hold = 0; await go(page, "/about");
    await context.route((url) => url.hostname === "storage.googleapis.com", async (route) => { await pause(900); await route.continue().catch(() => {}); });
    await page.evaluate(() => scrollTo(0, 0)); if (size === "phone") { await page.locator(".sh-nav-toggle").click(); await pause(300); } else { await page.locator(".sh-nav-trigger").first().hover(); await pause(300); }
    await page.locator('a[href="/top"]:visible').first().click(); await page.waitForURL("**/top*"); await page.waitForSelector(".sh-slogo"); await pause(200); await shot(page, `${size}-tiles-wait`); await pause(1800); await shot(page, `${size}-tiles-done`);
  });
  await context.close();
}
await browser.close();
