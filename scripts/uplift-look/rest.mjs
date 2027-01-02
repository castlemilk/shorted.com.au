// The lower half of home: the story, the list and the questions, on every width that changes it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, SITE, chromium, free, measure, open as plain, pause, session, settle, watch, webkit } from "./kit.mjs";
const dir = join(OUT, "rest"); mkdirSync(dir, { recursive: true });
const notes = {}; const note = (name, value) => { notes[name] = value; console.log(name, JSON.stringify(value)); writeFileSync(join(dir, "notes.json"), JSON.stringify(notes, null, 1)); };
const open = async (...args) => { const context = await plain(...args); if (args[0].browserType().name() === "chromium") await context.route(/\/v1\/home\/[\w-]+\.mp4$/, (route) => { const file = new URL(`./clips/${route.request().url().split("/").pop().replace("mp4", "webm")}`, import.meta.url); return existsSync(file) ? route.fulfill({ status: 200, contentType: "video/webm", body: readFileSync(file) }) : route.continue(); }); return context; };
const go = async (page) => { await page.goto(SITE + "/", { waitUntil: "load", timeout: 60000 }); await settle(page); await pause(600); };
const settled = (page) => page.evaluate(() => Promise.all([...document.images].filter((i) => i.complete && i.naturalWidth).map((i) => i.decode().catch(() => {}))));
const shot = async (page, name, options = {}) => { await settled(page); if (options.fullPage) { await page.screenshot(options); await settled(page); await pause(500); } return page.screenshot({ path: join(dir, `${name}.png`), animations: "allow", ...options }); };
async function scene(name, run) { try { await run(); } catch (e) { note(name, { broke: String(e.message).slice(0, 300) }); } }
/** Everything from a little above the story to a little into the footer. */
const lower = (page) => page.evaluate(() => { const at = (s) => document.querySelector(s).getBoundingClientRect(); const top = at(".sh-wm").top + scrollY - 140; return { x: 0, y: top, width: innerWidth, height: at(".sh-footer").top + scrollY - top + 160 }; });
const facts = (page) => page.evaluate(() => {
  const box = (s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return [b.x, b.y + scrollY, b.width, b.height].map((v) => Math.round(v * 10) / 10); };
  const lines = (e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((b) => b.width > 1).map((b) => Math.round(b.top / 8))).size; };
  const picks = [...document.querySelectorAll(".sh-lt-pick button")].map((b) => b.getBoundingClientRect());
  return { band: box(".sh-wm"), art: box(".sh-wm-art"), words: box(".sh-wm-words"), button: box(".sh-wm-words a"), rope: box(".sh-wm-sway"), headline: lines(document.querySelector(".sh-wm h2 span")), side: box(".sh-lt-side"), list: box(".sh-lt-list"), ask: box(".sh-ask"),
    pickRows: new Set(picks.map((b) => Math.round(b.top))).size, rows: [...document.querySelectorAll(".sh-lt-list li:not([hidden])")].map((li) => [Math.round(li.getBoundingClientRect().height), lines(li.querySelector(".sh-lt-words a")), li.querySelector(".sh-lt-words a").firstChild.textContent.slice(0, 50)]) };
});
async function film(page, name, act) {
  const cdp = await page.context().newCDPSession(page), folder = join(dir, `film-${name}`), times = []; mkdirSync(folder, { recursive: true }); let n = 0;
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => { writeFileSync(join(folder, `${String(n++).padStart(4, "0")}.jpg`), Buffer.from(data, "base64")); times.push(metadata.timestamp); cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {}); });
  const { width, height } = page.viewportSize();
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 84, maxWidth: width * 2, maxHeight: height * 2, everyNthFrame: 1 });
  try { await act(page); } finally { await cdp.send("Page.stopScreencast"); writeFileSync(join(folder, "times.json"), JSON.stringify(times)); note(`film-${name}`, { frames: n, seconds: +((times.at(-1) ?? 0) - (times[0] ?? 0)).toFixed(2) }); }
}
async function frames(page, name, act, rate = 1, ms = 1500) {
  const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  await page.evaluate(() => { const gaps = (window.__g = []); window.__go = true; let last = performance.now(); const tick = (now) => { gaps.push(now - last); last = now; if (window.__go) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await act(page); await pause(ms);
  const gaps = await page.evaluate(() => { window.__go = false; return window.__g.slice(2).sort((a, b) => a - b); }); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  note(`frames-${name}-x${rate}`, { n: gaps.length, usual: +gaps[gaps.length >> 1].toFixed(1), p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1), worst: +gaps.at(-1).toFixed(1), over34: gaps.filter((g) => g > 34).length });
}
const scrollBy = (page, y, n = 40) => page.evaluate(async ([y, n]) => { for (let i = 0; i < n; i++) { scrollBy(0, y / n); await new Promise(requestAnimationFrame); } }, [y, n]);
const to = (page, selector, above = 90) => page.evaluate(([s, above]) => scrollTo(0, document.querySelector(s).getBoundingClientRect().top + scrollY - above), [selector, above]);

const browser = await chromium.launch({ args: ["--no-sandbox"] });
for (const theme of ["dark", "light"]) for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1024, 768], [1200, 800], [1300, 800], [1440, 900], [1920, 1080]]) {
  const phone = width < 700, name = `${width}-${theme}`;
  await scene(name, async () => {
    const context = await open(browser, { size: phone ? "phone" : "desktop", theme, sharp: phone ? 2 : 1 }); const page = await context.newPage(); const seen = watch(page); page.setDefaultTimeout(8000); await page.setViewportSize({ width, height });
    await go(page); note(name, { ...(await facts(page)), ...(await measure(page)), ...seen });
    await shot(page, name, { fullPage: true, clip: await lower(page) });
    { await to(page, ".sh-wm", 64); await pause(900); await shot(page, `${name}-story`); }
    await context.close();
  });
}
for (const theme of ["dark", "light"]) await scene(`use-${theme}`, async () => {
  const context = await open(browser, { size: "desktop", theme }); const page = await context.newPage(); page.setDefaultTimeout(8000); await go(page);
  await to(page, ".sh-lt"); await page.locator(".sh-lt-list li:not([hidden])").nth(1).hover(); await pause(700); await shot(page, `use-hover-${theme}`);
  await page.mouse.down(); await pause(200); await shot(page, `use-press-${theme}`); await page.mouse.move(5, 5); await page.mouse.up();
  for (const kind of ["News", "Reports", "Articles"]) { await page.getByRole("button", { name: kind, exact: true }).click(); await pause(400); await shot(page, `use-${kind}-${theme}`); note(`use-${kind}-${theme}`, { y: await page.evaluate(() => scrollY), ...(await facts(page)).rows }); }
  await page.evaluate(() => document.querySelector(".sh-lt-list").scrollIntoView({ block: "end" })); await pause(300); await shot(page, `use-sticky-${theme}`);
  await page.locator(".sh-ask summary").first().click(); await pause(600); await to(page, ".sh-ask"); await pause(300); await shot(page, `use-question-${theme}`);
  await page.locator(".sh-wm").hover(); await pause(300); await shot(page, `use-story-hover-${theme}`);
  await page.locator(".sh-wm-words a").focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); await pause(300); await shot(page, `use-story-focus-${theme}`);
  await page.keyboard.press("Tab"); await pause(200); await shot(page, `use-pick-focus-${theme}`); for (let i = 0; i < 5; i++) await page.keyboard.press("Tab"); await pause(500); await shot(page, `use-row-focus-${theme}`);
  await context.close();
});
await scene("tap", async () => {
  const context = await open(browser, { size: "phone", theme: "light", sharp: 2 }); const page = await context.newPage(); page.setDefaultTimeout(8000); await go(page); await to(page, ".sh-lt", 70);
  const before = await page.evaluate(() => [scrollY, document.documentElement.scrollHeight]);
  for (const kind of ["News", "Reports", "Articles"]) { await page.getByRole("button", { name: kind, exact: true }).tap(); await pause(400); await shot(page, `tap-${kind}`); note(`tap-${kind}`, { before, now: await page.evaluate(() => [scrollY, document.documentElement.scrollHeight, Math.round(document.querySelector(".sh-lt-pick").getBoundingClientRect().top)]) }); }
  // A tap on a row leaves for the page; Back finds the same list at the same place.
  await page.locator(".sh-lt-list li:not([hidden]) a").nth(1).tap(); await page.waitForURL("**/blog/**", { timeout: 20000 }); await pause(800); await page.goBack(); await pause(2500); await shot(page, "tap-back");
  note("tap-back", { chosen: await page.locator('.sh-lt-pick [aria-pressed="true"]').textContent(), y: await page.evaluate(() => scrollY), hovered: await page.evaluate(() => document.querySelectorAll(".sh-lt-list li:hover").length) });
  await context.close();
});
await scene("moves", async () => {
  for (const [size, theme] of [["desktop", "light"], ["phone", "light"]]) {
    const context = await open(browser, { size, theme, sharp: size === "phone" ? 2 : 1 }); const page = await context.newPage(); page.setDefaultTimeout(8000); await go(page);
    await to(page, ".sh-wm", size === "phone" ? 64 : 120); await pause(300);
    await film(page, `story-${size}-${theme}`, () => pause(11600));
    await to(page, ".sh-wm", 900); await pause(300); await frames(page, `over-story-${size}-${theme}`, () => scrollBy(page, 1400, 90)); await to(page, ".sh-wm", 900); await pause(300); await frames(page, `over-story-${size}-${theme}`, () => scrollBy(page, 1400, 90), 4);
    await to(page, ".sh-wm", 60); await frames(page, `rest-${size}-${theme}`, () => pause(2500), 4);
    await to(page, ".sh-lt"); await pause(300); note(`away-${size}-${theme}`, { moving: await page.locator(".sh-wm-sway.is-moving").count() });
    if (size === "desktop") await film(page, `list-${theme}`, async () => { const rows = page.locator(".sh-lt-list li:not([hidden])"); for (const i of [0, 1, 2, 3]) { const b = await rows.nth(i).boundingBox(); await page.mouse.move(b.x + 420, b.y + 60, { steps: 16 }); await pause(650); } for (const kind of ["Reports", "Articles", "All"]) { const b = await page.getByRole("button", { name: kind, exact: true }).boundingBox(); await page.mouse.move(b.x + 20, b.y + 20, { steps: 24 }); await pause(150); await page.mouse.down(); await pause(60); await page.mouse.up(); await pause(900); } });
    else await film(page, `list-${theme}`, async () => { await pause(500); for (const kind of ["News", "Reports", "Articles", "All"]) { await page.getByRole("button", { name: kind, exact: true }).tap(); await pause(1000); } });
    await context.close();
  }
  const context = await open(browser, { size: "desktop", theme: "dark" }); const page = await context.newPage(); await page.emulateMedia({ reducedMotion: "reduce" }); await go(page); await to(page, ".sh-wm"); await pause(700); note("less-motion", { moving: await page.locator(".sh-wm-sway.is-moving").count() }); await context.close();
});
await scene("late", async () => {
  const context = await open(browser, { size: "desktop", theme: "light" }); const page = await context.newPage(); let let_go; const held = new Promise((r) => (let_go = r));
  await context.route(/widow-maker(-1000)?\.webp/, async (route) => { await held; await route.continue(); });
  await page.goto(SITE + "/", { waitUntil: "domcontentloaded" }); await pause(2500); await to(page, ".sh-wm", 64); await pause(1500); await page.screenshot({ path: join(dir, "late-before.png") }); let_go(); await pause(1500); await page.screenshot({ path: join(dir, "late-after.png") }); await context.close();
});
await scene("shifts", async () => {
  for (const size of ["phone", "desktop"]) { const context = await open(browser, { size, theme: "light" }); const page = await context.newPage(); await page.addInitScript(() => { window.__s = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__s.push([+e.value.toFixed(4), ...e.sources.slice(0, 2).map((s) => `${s.node?.nodeName}.${String(s.node?.className ?? "").slice(0, 40)}`)]); }).observe({ type: "layout-shift", buffered: true }); }); await page.goto(SITE + "/", { waitUntil: "load" }); await pause(1500); for (let i = 0; i < 24; i++) { await scrollBy(page, 260, 8); await pause(90); } note(`shifts-${size}`, await page.evaluate(() => window.__s)); await context.close(); }
});
await scene("members", async () => {
  for (const [name, member] of [["free", free], ["premium", session]]) { const context = await open(browser, { size: "desktop", theme: "dark", session: member }); const page = await context.newPage(); await go(page); await to(page, ".sh-lt"); await pause(900); await shot(page, `offer-${name}`); note(`offer-${name}`, { says: await page.evaluate(() => document.querySelector(".sh-lt-side .sh-lt-offer")?.innerText ?? null) }); await context.close(); }
});
await browser.close();
for (const px of [24, 32]) await scene(`letters-${px}`, async () => {
  const large = await chromium.launch({ args: ["--no-sandbox", `--blink-settings=defaultFontSize=${px}`] });
  for (const [width, height] of [[390, 844], [820, 1100], [1440, 900]]) { const context = await open(large, { size: "desktop", theme: "dark" }); const page = await context.newPage(); await page.setViewportSize({ width, height }); await go(page); note(`letters-${px}-${width}`, { ...(await facts(page)), ...(await measure(page)) }); await shot(page, `letters-${px}-${width}`, { fullPage: true, clip: await lower(page) }); await context.close(); }
  await large.close();
});
await scene("webkit", async () => {
  const safari = await webkit.launch();
  for (const [size, theme] of [["desktop", "light"], ["phone", "dark"]]) { const context = await open(safari, { size, theme, sharp: size === "phone" ? 2 : 1 }); const page = await context.newPage(); const seen = watch(page); await go(page); note(`webkit-${size}`, { ...(await facts(page)), ...seen }); for (const [part, at] of [["story", ".sh-wm"], ["list", ".sh-lt"], ["ask", ".sh-ask"]]) { await to(page, at, 70); await pause(900); await shot(page, `webkit-${size}-${theme}-${part}`); } await context.close(); }
  await safari.close();
});
