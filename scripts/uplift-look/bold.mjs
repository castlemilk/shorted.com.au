// The redesign's home page in real browsers: whole pages, each response on its own, films of the
// movements, how even the frames are, and how the page loads on a slow phone.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, SITE, chromium, webkit, measure, open as plain, pause, session, settle, watch } from "./kit.mjs";
const dir = join(OUT, "bold"); mkdirSync(dir, { recursive: true });
const notes = []; const note = (name, value) => { notes.push({ name, ...value }); console.log(JSON.stringify(notes.at(-1)).slice(0, 900)); writeFileSync(join(dir, "notes.json"), JSON.stringify(notes, null, 1)); };
const scene = async (name, run) => { try { await run(); } catch (e) { note(name, { broke: String(e.message).slice(0, 300) }); } };
// This Chromium has no licence for the clips' format, so it gets the same clips in one that it plays.
const open = async (...args) => { const context = await plain(...args); if (args[0].browserType().name() === "chromium") await context.route(/\/v1\/home\/[\w-]+\.mp4$/, (route) => { const file = new URL(`./clips/${route.request().url().split("/").pop().replace("mp4", "webm")}`, import.meta.url); return existsSync(file) ? route.fulfill({ status: 200, contentType: "video/webm", body: readFileSync(file) }) : route.continue(); }); return context; };
const go = async (page, path = "/") => { await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 }); await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {}); await pause(2600); };
const shot = (page, name, options = {}) => page.screenshot({ path: join(dir, `${name}.jpg`), type: "jpeg", quality: 88, animations: "allow", ...options });
const row = (page, n) => page.locator(".sh-rk-row").nth(n);
const still = (page) => page.evaluate(() => document.querySelectorAll("video").forEach((v) => v.pause()));

/** Every frame the browser paints, with its time, for a film made elsewhere. */
async function film(page, name, act) {
  const cdp = await page.context().newCDPSession(page), folder = join(dir, `film-${name}`), times = []; mkdirSync(folder, { recursive: true }); let n = 0;
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => { writeFileSync(join(folder, `${String(n++).padStart(4, "0")}.jpg`), Buffer.from(data, "base64")); times.push(metadata.timestamp); cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {}); });
  const { width, height } = page.viewportSize();
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 84, maxWidth: width * 2, maxHeight: height * 2, everyNthFrame: 1 });
  try { await act(page); } finally { await cdp.send("Page.stopScreencast"); writeFileSync(join(folder, "times.json"), JSON.stringify(times)); note(`film-${name}`, { frames: n, seconds: +((times.at(-1) ?? 0) - (times[0] ?? 0)).toFixed(2) }); }
}
/** The gaps between frames while `act` runs. */
async function frames(page, name, act, rate = 1, ms = 1500) {
  const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  await page.evaluate(() => { const gaps = (window.__g = []); window.__go = true; let last = performance.now(); const tick = (now) => { gaps.push(now - last); last = now; if (window.__go) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await act(page); await pause(ms);
  const gaps = await page.evaluate(() => { window.__go = false; return window.__g.slice(2).sort((a, b) => a - b); }); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  note(`frames-${name}-x${rate}`, { n: gaps.length, usual: +gaps[gaps.length >> 1].toFixed(1), p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1), worst: +gaps.at(-1).toFixed(1), over34: gaps.filter((g) => g > 34).length });
}
const touch = async (page, points, { hold = 0, each = 24 } = {}) => {
  const cdp = await page.context().newCDPSession(page); const [first, ...rest] = points; const at = ([x, y]) => [{ x, y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(first) }); await pause(30);
  for (const p of rest) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(p) }); await pause(each); }
  await pause(hold); return () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
const path = (from, to, n = 24) => Array.from({ length: n + 1 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n]);
const scrollBy = (page, y, n = 40) => page.evaluate(async ([y, n]) => { for (let i = 0; i < n; i++) { scrollBy(0, y / n); await new Promise(requestAnimationFrame); } }, [y, n]);

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const LOOKS = [["desktop", "dark"], ["desktop", "light"], ["phone", "dark"], ["phone", "light"]];
for (const [size, theme] of LOOKS) {
  const name = `${size}-${theme}`, phone = size === "phone";
  const context = await open(browser, { size, theme, sharp: phone ? 2 : 1 }); const page = await context.newPage(); const seen = watch(page); page.setDefaultTimeout(8000);
  await scene(`${name}-page`, async () => {
    await go(page); await shot(page, `${name}-1-top`);
    note(`${name}-clip`, await page.evaluate(() => { const v = document.querySelector(".sh-top video"); return { src: v?.src.split("/").pop(), playing: v && !v.paused, on: v?.className, stills: [...document.querySelectorAll(".sh-top img")].map((i) => `${i.currentSrc.split("/").pop()} ${i.naturalWidth}`) }; }));
    await settle(page); await still(page); await shot(page, `${name}-0-page`, { fullPage: true });
    note(`${name}-measure`, await measure(page));
    note(`${name}-loads`, { home: await page.evaluate(() => performance.getEntriesByType("resource").filter((r) => r.name.includes("/v1/home/")).map((r) => `${r.name.split("/").pop()} ${Math.round(r.encodedBodySize / 1024)}`)) });
  });
  await scene(`${name}-row`, async () => {
    await row(page, 0).scrollIntoViewIfNeeded(); await row(page, 0).click({ position: { x: 90, y: 30 } }); await pause(800); await shot(page, `${name}-2-row`);
    await page.locator(".sh-rk-order").first().click(); await pause(170); await shot(page, `${name}-3-order-mid`); await pause(700); await shot(page, `${name}-3-order`);
    await page.locator(".sh-rk-order").last().click(); await pause(600); await row(page, 0).click({ position: { x: 90, y: 30 } }); await pause(500);
  });
  await scene(`${name}-day`, async () => {
    const line = page.locator(".sh-rk-line").nth(2); await line.scrollIntoViewIfNeeded(); await page.evaluate(() => scrollBy(0, 120)); await pause(300); const b = await line.boundingBox();
    if (!phone) { await page.mouse.move(b.x + b.width * 0.5, b.y + 50, { steps: 6 }); await pause(600); await shot(page, `${name}-4-day`); await page.mouse.move(5, 300); }
    else {
      const was = await page.evaluate(() => scrollY);
      const up = await touch(page, path([b.x + 60, b.y + 50], [b.x + 210, b.y + 56])); await pause(500); await shot(page, `${name}-4-day`); note(`${name}-slide`, { scrolled: (await page.evaluate(() => scrollY)) - was, day: await page.locator(".sh-rk-day").allTextContents() }); await up(); await pause(300);
      note(`${name}-slide-after`, { open: await page.locator('.sh-rk-row[aria-expanded="true"]').count() });
      const off = await touch(page, path([b.x + 120, b.y + 60], [b.x + 126, b.y - 160])); await off(); await pause(500);
      note(`${name}-scroll-over-line`, { scrolled: (await page.evaluate(() => scrollY)) - was, open: await page.locator('.sh-rk-row[aria-expanded="true"]').count() });
    }
  });
  await scene(`${name}-period`, async () => {
    await page.locator(".sh-rk").scrollIntoViewIfNeeded(); await page.evaluate(() => document.querySelector(".sh-rk").scrollIntoView()); await pause(200);
    await page.locator(".sh-rk .sh-range-opt", { hasText: "1Y" }).click(); await pause(260); await shot(page, `${name}-5-period-mid`); await pause(1200); await shot(page, `${name}-5-period`);
    await page.locator(".sh-rk .sh-range-opt", { hasText: "3M" }).click(); await pause(1200);
  });
  await scene(`${name}-more`, async () => { await page.locator(".sh-rk-foot .sh-btn--ink").click(); await page.waitForFunction(() => document.querySelectorAll(".sh-rk-li").length === 20); await pause(700); await page.locator(".sh-rk-foot").scrollIntoViewIfNeeded(); await shot(page, `${name}-6-more`); });
  await scene(`${name}-map`, async () => {
    await page.evaluate(() => document.querySelector(".sh-rm").scrollIntoView({ block: "start" })); await pause(700); await shot(page, `${name}-7-map`);
    for (const n of [0, 8]) { await page.locator(".sh-rm-tile").nth(n).click(); await pause(400); await shot(page, `${name}-7-card-${n}`); await page.keyboard.press("Escape"); }
    await page.locator(".sh-rm .sh-range-opt", { hasText: "Level" }).click(); await pause(400); await shot(page, `${name}-7-level`);
    note(`${name}-nav-search`, await page.evaluate(() => { const e = document.querySelector(".sh-header-search"); return { class: e.className, box: JSON.stringify(e.getBoundingClientRect().toJSON()) }; }));
  });
  await scene(`${name}-search`, async () => { await page.evaluate(() => scrollTo(0, 0)); await pause(300); await page.locator(".sh-top-search a").click(); await pause(700); await shot(page, `${name}-8-search`); await page.keyboard.press("Escape"); });
  note(`${name}-errors`, seen);
  await context.close();
}

// Films: a computer in the dark and a phone in the light, then a phone in the dark.
for (const [size, theme] of [["desktop", "dark"], ["phone", "dark"], ["phone", "light"]]) {
  const name = `${size}-${theme}`, phone = size === "phone"; const context = await open(browser, { size, theme, sharp: phone ? 2 : 1 }); const page = await context.newPage(); page.setDefaultTimeout(8000);
  await scene(`${name}-film-load`, async () => { await film(page, `${name}-1-open`, async () => { await page.goto(SITE + "/", { waitUntil: "load" }); await pause(6500); await scrollBy(page, phone ? 720 : 700, 70); await pause(1200); }); });
  await scene(`${name}-film-list`, async () => {
    await page.evaluate(() => document.querySelector(".sh-rk").scrollIntoView()); await pause(500);
    await film(page, `${name}-2-list`, async () => {
      const b = await page.locator(".sh-rk-line").nth(1).boundingBox(); await pause(400);
      if (phone) { const up = await touch(page, [...path([b.x + 30, b.y + 50], [b.x + 260, b.y + 52], 60), ...path([b.x + 260, b.y + 52], [b.x + 120, b.y + 52], 40)], { hold: 300 }); await up(); }
      else { for (const [x, y] of [...path([b.x + 20, b.y + 50], [b.x + b.width - 80, b.y + 50], 70), ...path([b.x + b.width - 80, b.y + 50], [b.x + b.width * 0.5, b.y + 50], 30)]) { await page.mouse.move(x, y); await pause(18); } await pause(300); }
      await pause(500); await row(page, 1).click({ position: { x: 90, y: 30 } }); await pause(1400); await row(page, 1).click({ position: { x: 90, y: 30 } }); await pause(700);
      await page.locator(".sh-rk-order").first().click(); await pause(1200); await page.locator(".sh-rk-order").last().click(); await pause(1100);
      await page.locator(".sh-rk .sh-range-opt", { hasText: "1Y" }).click(); await pause(1500); await page.locator(".sh-rk .sh-range-opt", { hasText: "3M" }).click(); await pause(1300);
    });
  });
  await scene(`${name}-film-map`, async () => { await page.evaluate(() => document.querySelector(".sh-rm").scrollIntoView()); await pause(900); await film(page, `${name}-3-map`, async () => { await pause(400); for (const n of [2, 9]) { await page.locator(".sh-rm-tile").nth(n).click(); await pause(1300); await page.keyboard.press("Escape"); await pause(400); } }); });
  await scene(`${name}-frames`, async () => {
    for (const rate of [1, 4]) {
      await go(page); await frames(page, `${name}-still-page`, () => pause(1500), rate, 0);
      await frames(page, `${name}-scroll`, () => scrollBy(page, 2600, 130), rate, 200);
      await page.evaluate(() => document.querySelector(".sh-rk").scrollIntoView()); await pause(300);
      await frames(page, `${name}-open`, () => row(page, 1).click({ position: { x: 90, y: 30 } }), rate, 600); await row(page, 1).click({ position: { x: 90, y: 30 } }); await pause(600);
      await frames(page, `${name}-order`, () => page.locator(".sh-rk-order").first().click(), rate, 700); await page.locator(".sh-rk-order").last().click(); await pause(600);
      await frames(page, `${name}-bend`, () => page.locator(".sh-rk .sh-range-opt", { hasText: "6M" }).click(), rate, 1500);
      if (!phone) { const b = await page.locator(".sh-rk-line").nth(1).boundingBox(); await frames(page, `${name}-point`, async () => { for (const [x, y] of path([b.x + 20, b.y + 50], [b.x + 500, b.y + 50], 60)) { await page.mouse.move(x, y); await pause(16); } }, rate, 200); }
    }
  });
  await context.close();
}

// How it loads: this page and the one that is live now, on a phone with a slow line and processor.
for (const [name, slow] of [["quick", false], ["slow", true]]) await scene(`load-${name}`, async () => {
  for (const theme of ["dark", "light"]) {
    const context = await plain(browser, { size: "phone", theme, sharp: 2 }); const page = await context.newPage(); const cdp = await context.newCDPSession(page); await cdp.send("Network.enable");
    if (slow) { await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 7.5e5 / 8 }); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 }); }
    await page.addInitScript(() => { window.__v = { cls: 0, long: 0 }; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__v.lcp = [Math.round(e.startTime), e.element?.className?.toString().slice(0, 40) || e.element?.tagName, e.url?.split("/").pop()]; }).observe({ type: "largest-contentful-paint", buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__v.cls += e.value; (window.__v.from ??= []).push(e.sources.slice(0, 2).map((s) => s.node?.className?.toString().slice(0, 40)).join("+") + " " + e.value.toFixed(3)); } }).observe({ type: "layout-shift", buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__v.long += Math.max(0, e.duration - 50); }).observe({ type: "longtask", buffered: true }); });
    await page.goto(SITE + "/", { waitUntil: "load", timeout: 90000 }); await pause(6000);
    note(`load-${name}-${theme}`, await page.evaluate(() => { const nav = performance.getEntriesByType("navigation")[0], res = performance.getEntriesByType("resource"); const kb = (l) => Math.round(l.reduce((s, r) => s + (r.transferSize || r.encodedBodySize), 0) / 1024); return { fcp: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0), lcp: window.__v.lcp, cls: +window.__v.cls.toFixed(4), from: window.__v.from, long: Math.round(window.__v.long), load: Math.round(nav.loadEventEnd), html: Math.round(nav.encodedBodySize / 1024), js: kb(res.filter((r) => /\.js/.test(r.name))), css: kb(res.filter((r) => /\.css/.test(r.name))), pictures: kb(res.filter((r) => /\.(webp|png|svg|jpg)/.test(r.name))), clip: res.filter((r) => /\.mp4/.test(r.name)).map((r) => `${r.name.split("/").pop()} at ${Math.round(r.startTime)}`), nodes: document.querySelectorAll("*").length }; }));
    await context.close();
  }
});

// Less movement, letters twice the size, narrow and middling screens, a member, and Safari's engine.
await scene("less", async () => { const context = await open(browser, { size: "phone", theme: "dark" }); const page = await context.newPage(); await page.emulateMedia({ reducedMotion: "reduce" }); await go(page); note("less", await page.evaluate(() => ({ clip: document.querySelector(".sh-top video")?.src || null, running: document.getAnimations().filter((a) => a.playState === "running").map((a) => a.animationName ?? a.transitionProperty) }))); await row(page, 0).click({ position: { x: 90, y: 30 } }); await pause(100); await shot(page, "less"); await context.close(); });
for (const [name, viewport, root] of [["letters-phone", { width: 390, height: 844 }, 32], ["letters-desktop", { width: 1440, height: 900 }, 32], ["w320", { width: 320, height: 640 }], ["w360", { width: 360, height: 740 }], ["w700", { width: 700, height: 900 }], ["w820", { width: 820, height: 1100 }], ["w1100", { width: 1100, height: 800 }], ["w1920", { width: 1920, height: 1080 }]]) await scene(name, async () => {
  const context = await open(browser, { size: "desktop", theme: "dark" }); const page = await context.newPage(); await page.setViewportSize(viewport); if (root) await page.addInitScript((px) => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = px + "px"; }), root);
  await go(page); await row(page, 0).click({ position: { x: 90, y: 30 } }); await settle(page); await still(page); await shot(page, name, { fullPage: true, clip: { x: 0, y: 0, width: viewport.width, height: Math.min(root ? 5200 : 3400, await page.evaluate(() => document.documentElement.scrollHeight)) } }); note(name, { ...(await measure(page)), root: await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), top: await page.evaluate(() => [...document.querySelectorAll(".sh-top img, .sh-top video")].slice(0, 3).map((i) => `${(i.currentSrc || i.src).split("/").pop()} ${i.complete} ${i.naturalWidth ?? i.videoWidth} ${getComputedStyle(i).display} ${i.className}`)) }); await context.close();
});
await scene("member", async () => { const context = await open(browser, { size: "phone", theme: "light", session, sharp: 2 }); const page = await context.newPage(); await go(page); await row(page, 0).click({ position: { x: 90, y: 30 } }); await pause(700); await page.locator(".sh-rk .sh-star").click(); await pause(300); await shot(page, "member-star"); await context.close(); });
await browser.close();
await scene("webkit", async () => { const safari = await webkit.launch(); for (const [size, theme] of [["phone", "dark"], ["desktop", "light"]]) { const context = await open(safari, { size, theme, sharp: 1 }); const page = await context.newPage(); const seen = watch(page); await go(page); await row(page, 0).click({ position: { x: 90, y: 30 } }); await settle(page); await shot(page, `webkit-${size}-${theme}`, { fullPage: true }); note(`webkit-${size}`, { ...(await measure(page)), ...seen }); await context.close(); } await safari.close(); });
