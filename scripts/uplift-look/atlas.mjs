// The Atlas home page: three days and two bad ones, every width, its clips, its controls, and how
// fast it loads beside the page that visitors get now. Needs the servers that look.sh starts for DAYS.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, chromium, measure, open as plain, pause, settle, watch, webkit } from "./kit.mjs";
const dir = join(OUT, "atlas"); mkdirSync(dir, { recursive: true });
const DAYS = { now: 3101, other: 3102, quiet: 3103, broken: 3104, fail: 3105 }, TODAY = 3021;
const notes = {}; const note = (name, value) => { notes[name] = value; console.log(name, JSON.stringify(value)); writeFileSync(join(dir, "notes.json"), JSON.stringify(notes, null, 1)); };
const open = async (...args) => { const context = await plain(...args); if (args[0].browserType().name() === "chromium") await context.route(/\/v1\/atlas\/[\w-]+\.mp4$/, (route) => { const file = new URL(`./clips/${route.request().url().split("/").pop().replace("mp4", "webm")}`, import.meta.url); return existsSync(file) ? route.fulfill({ status: 200, contentType: "video/webm", body: readFileSync(file) }) : route.continue(); }); return context; };
const at = (day) => `http://localhost:${DAYS[day]}/`;
const go = async (page, day = "now") => { await page.goto(at(day), { waitUntil: "load", timeout: 90000 }); await settle(page); await pause(900); };
const settled = (page) => page.evaluate(() => Promise.all([...document.images].filter((i) => i.complete && i.naturalWidth).map((i) => i.decode().catch(() => {}))));
const shot = async (page, name, options = {}) => { await settled(page); if (options.fullPage) { await page.screenshot(options); await settled(page); await pause(500); } return page.screenshot({ path: join(dir, `${name}.png`), animations: "allow", ...options }); };
async function scene(name, run) { try { await run(); } catch (e) { note(name, { broke: String(e.message).slice(0, 300) }); } }
const to = (page, selector, above = 90) => page.evaluate(([s, above]) => scrollTo(0, document.querySelector(s).getBoundingClientRect().top + scrollY - above), [selector, above]);
const scrollBy = (page, y, n = 40) => page.evaluate(async ([y, n]) => { for (let i = 0; i < n; i++) { scrollBy(0, y / n); await new Promise(requestAnimationFrame); } }, [y, n]);
const facts = (page) => page.evaluate(() => {
  const box = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y + scrollY, b.width, b.height].map(Math.round); };
  const lines = (e) => { if (!e) return 0; const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((b) => b.width > 1).map((b) => Math.round(b.top / 10))).size; };
  // Words that leave their tile, and words that lie on other words.
  const out = [...document.querySelectorAll(".sh-at-tile")].flatMap((tile) => { const t = tile.getBoundingClientRect(); return [...tile.querySelectorAll("h1,h2,p,small,b,a,button,.sh-num,dt,dd")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.left < t.left - 1 || b.right > t.right + 1 || b.bottom > t.bottom + 1) && !e.closest(".sh-visually-hidden,.sh-rm-map"); }).map((e) => `${tile.className.slice(11, 30)}: ${e.className || e.tagName} ${e.textContent.trim().slice(0, 24)}`); }).slice(0, 8);
  const words = [...document.querySelectorAll(".sh-at-plot b, .sh-at-fig, .sh-at-co b, .sh-at-co h2, .sh-at-co small")].filter((e) => e.getClientRects().length); const over = [];
  words.forEach((a, i) => words.slice(i + 1).forEach((b) => { const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()]; if (p.left < q.right && q.left < p.right && p.top < q.bottom - 1 && q.top < p.bottom - 1) over.push(`${a.textContent} / ${b.textContent}`); }));
  const wordy = [...document.querySelectorAll(".sh-rk-row")].filter((r) => { const b = r.querySelector(".sh-rk-id b"); return b.scrollWidth > b.clientWidth + 1; }).map((r) => r.textContent.slice(0, 24)); const names = [...document.querySelectorAll(".sh-rk-id b")].filter((e) => e.scrollHeight > e.clientHeight + 2).map((e) => e.textContent);
  return { say: document.querySelector(".sh-at-say")?.textContent ?? null, sayLines: lines(document.querySelector(".sh-at-say")), tiles: [...document.querySelectorAll(".sh-at > .sh-at-tile")].map((e) => [e.className.replace("sh-at-tile ", ""), ...box(e)]), rowWidths: [...document.querySelectorAll(".sh-rk-row")].slice(0, 1).map((e) => [...e.children].map((c) => Math.round(c.getBoundingClientRect().width))), cutNames: names, wordy, out, over, storyLines: lines(document.querySelector(".sh-story h2")), videos: document.querySelectorAll("video").length, pics: [...document.querySelectorAll(".sh-at-pic img, .sh-story img")].map((i) => [i.currentSrc.split("/").pop().slice(0, 40), i.complete, i.naturalWidth, i.getBoundingClientRect().width | 0, getComputedStyle(i).opacity]) };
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
for (let i = 0; i < 90; i++) { const up = await Promise.all([...Object.values(DAYS), TODAY].map((port) => fetch(`http://localhost:${port}/about`).then((r) => r.ok, () => false))); if (up.every(Boolean)) break; await pause(1000); }

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const WIDTHS = { now: [[320, 640], [390, 844], [700, 900], [768, 1024], [1000, 800], [1100, 800], [1200, 800], [1280, 800], [1440, 900], [1920, 1080]], other: [[320, 640], [390, 844], [820, 1100], [1440, 900]], quiet: [[390, 844], [820, 1100], [1440, 900]], broken: [[1440, 900]], fail: [[390, 844], [1440, 900]] };
for (const [day, widths] of Object.entries(WIDTHS)) for (const theme of ["dark", "light"]) for (const [width, height] of widths) {
  const phone = width < 700, name = `${day}-${width}-${theme}`;
  await scene(name, async () => {
    const context = await open(browser, { size: phone ? "phone" : "desktop", theme, sharp: phone ? 2 : 1 }); const page = await context.newPage(); const seen = watch(page); page.setDefaultTimeout(8000); await page.setViewportSize({ width, height });
    await go(page, day); note(name, { ...(await facts(page)), ...(await measure(page)), ...seen });
    await shot(page, name, { fullPage: true }); await context.close();
  });
}
for (const theme of ["dark", "light"]) await scene(`use-${theme}`, async () => {
  const context = await open(browser, { size: "desktop", theme }); const page = await context.newPage(); page.setDefaultTimeout(8000); await go(page);
  const s = (name) => shot(page, `use-${name}-${theme}`);
  await to(page, ".sh-at-lead", 80); const land = await page.locator(".sh-at-land").boundingBox(); await page.mouse.move(land.x + land.width * 0.4, land.y + 120); await pause(400); await s("lead");
  await page.mouse.move(land.x + 20, land.y + 120); await pause(300); await s("lead-edge");
  await to(page, ".sh-rk", 80); const rows = page.locator(".sh-rk-row"); const line = await rows.nth(1).locator(".sh-rk-line").boundingBox(); await page.mouse.move(line.x + 60, line.y + 25); await pause(400); await s("day");
  await rows.nth(1).click(); await pause(700); await s("open"); note(`open-${theme}`, await page.evaluate(() => [...document.querySelectorAll(".sh-rk-row")].slice(0, 9).map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y)]; })));
  await rows.nth(1).click(); await pause(500); await page.mouse.move(5, 300); await page.getByRole("button", { name: "Change", exact: true }).click(); await pause(180); await page.screenshot({ path: join(dir, `use-glide-${theme}.png`) }); await pause(700); await s("order");
  await page.getByRole("button", { name: "Sold short", exact: true }).click(); await pause(600); await page.getByRole("radio", { name: "1Y" }).click(); await pause(1600); await s("year");
  await page.getByRole("button", { name: "Show 10 more" }).click(); await pause(1800); await to(page, ".sh-rk", 80); await s("more");
  await to(page, ".sh-rm", 80); await pause(400); await page.locator(".sh-rm-tile").nth(4).click(); await pause(500); await s("map"); await page.keyboard.press("Escape"); await page.getByRole("radio", { name: "Level" }).click(); await pause(400); await s("level");
  await to(page, ".sh-story", 120); await page.locator(".sh-story").hover(); await pause(300); await s("story"); await page.locator(".sh-ask summary").first().click(); await pause(500); await to(page, ".sh-ask", 80); await s("question");
  await page.evaluate(() => scrollTo(0, 0)); await pause(300); await page.locator(".sh-at-place.is-first").hover(); await pause(1100); await s("place"); await page.locator(".sh-at-search a").focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); await pause(200); await s("focus-search"); await page.keyboard.press("Tab"); await pause(200); await s("focus-place");
  await page.keyboard.press("Shift+Tab"); await page.locator(".sh-at-search a").click(); await pause(900); await s("search"); await context.close();
});
await scene("words", async () => {
  // The longest headline the rules can write, at every step of its size.
  for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1000, 800], [1200, 800], [1440, 900]]) { const context = await open(browser, { size: width < 700 ? "phone" : "desktop", theme: "dark", sharp: width < 700 ? 2 : 1 }); const page = await context.newPage(); await page.setViewportSize({ width, height }); await go(page); await page.evaluate(() => { document.querySelector(".sh-at-say").textContent = "Short sellers are crowded into battery metals and data centres."; document.querySelector(".sh-at-open").classList.add("is-long"); scrollTo(0, 0); }); await pause(400); note(`words-${width}`, await facts(page).then(({ sayLines, out, tiles }) => ({ sayLines, out, first: tiles[0] }))); await shot(page, `words-${width}`); await context.close(); }
});
await scene("phone", async () => {
  const context = await open(browser, { size: "phone", theme: "light", sharp: 2 }); const page = await context.newPage(); page.setDefaultTimeout(8000); await go(page);
  await to(page, ".sh-at-lead", 80); const line = await page.locator(".sh-at-land").boundingBox(); const touch = await context.newCDPSession(page); const y = line.y + line.height / 2; const finger = (type, x) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] }); await finger("touchStart", line.x + 40); for (let x = 50; x < 200; x += 10) await finger("touchMove", line.x + x); await pause(300); await shot(page, "phone-slide"); await finger("touchEnd"); await pause(600); note("slide-stays", page.url()); await to(page, ".sh-rk", 70); await page.locator(".sh-rk-row").nth(1).tap(); await pause(800); await shot(page, "phone-open"); await to(page, ".sh-rm", 70); await pause(500); await page.locator(".sh-rm-tile").nth(2).tap(); await pause(500); await shot(page, "phone-map"); await context.close();
});
await scene("clips", async () => {
  const clip = (page) => page.evaluate(() => [...document.querySelectorAll(".sh-at-pic video")].map((v) => [v.currentSrc.split("/").pop(), !v.paused, +getComputedStyle(v).opacity, +v.currentTime.toFixed(1)]));
  const asked = (page) => { const list = []; page.on("request", (r) => /\.mp4/.test(r.url()) && list.push(r.url().split("/").pop())); return list; };
  for (const size of ["desktop", "phone"]) { const context = await open(browser, { size, theme: "dark", sharp: size === "phone" ? 2 : 1 }); const page = await context.newPage(); const files = asked(page); await page.goto(at("now"), { waitUntil: "load" }); await pause(300); const early = [...files]; await pause(3500); const top = await clip(page); if (size === "desktop") { await to(page, ".sh-at-place.is-second", 80); await pause(2500); } const then = await clip(page); await to(page, ".sh-footer", 0); await pause(1500); note(`clips-${size}`, { early, top, then, away: await clip(page), files }); await context.close(); }
  for (const [name, set] of [["less-motion", (c, p) => p.emulateMedia({ reducedMotion: "reduce" })], ["save-data", (c) => c.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true, effectiveType: "4g" } }))], ["slow", (c) => c.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { effectiveType: "3g" } }))], ["small", (c) => c.addInitScript(() => Object.defineProperty(navigator, "deviceMemory", { value: 2 }))]]) { const context = await open(browser, { size: "phone", theme: "dark" }); const page = await context.newPage(); const files = asked(page); await set(context, page); await page.goto(at("now"), { waitUntil: "load" }); await pause(3000); await scrollBy(page, 5000, 60); await pause(800); note(`clips-${name}`, { files, clips: await clip(page) }); await context.close(); }
});
await scene("moves", async () => {
  for (const [size, theme] of [["desktop", "dark"], ["phone", "dark"]]) {
    const context = await open(browser, { size, theme, sharp: size === "phone" ? 2 : 1 }); const page = await context.newPage(); page.setDefaultTimeout(8000);
    await film(page, `start-${size}`, async () => { await page.goto(at("now"), { waitUntil: "load" }); await pause(5000); });
    await go(page); await pause(1500); for (const rate of [1, 4]) { await page.evaluate(() => scrollTo(0, 0)); await pause(600); await frames(page, `down-${size}`, () => scrollBy(page, size === "phone" ? 5200 : 3600, 200), rate); }
    await page.evaluate(() => scrollTo(0, 0)); await pause(500); await frames(page, `rest-${size}`, () => pause(2500), 4);
    if (size === "desktop") { await to(page, ".sh-rk", 80); await pause(400); await film(page, "ranking", async () => { const rows = page.locator(".sh-rk-row"); const b = await rows.nth(4).boundingBox(); await page.mouse.move(b.x + 30, b.y + 40, { steps: 20 }); await pause(300); await page.mouse.click(b.x + 30, b.y + 40); await pause(1000); await page.mouse.click(b.x + 30, b.y + 40); await pause(700); await page.getByRole("button", { name: "Change", exact: true }).click(); await pause(1100); await page.getByRole("button", { name: "Sold short", exact: true }).click(); await pause(1100); await page.getByRole("radio", { name: "6M" }).click(); await pause(1800); }); }
    await context.close();
  }
});
await scene("shifts", async () => {
  for (const size of ["phone", "desktop"]) { const context = await open(browser, { size, theme: "light" }); const page = await context.newPage(); await page.addInitScript(() => { window.__s = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__s.push([+e.value.toFixed(4), ...e.sources.slice(0, 2).map((s) => `${s.node?.nodeName}.${String(s.node?.className ?? "").slice(0, 40)}`)]); }).observe({ type: "layout-shift", buffered: true }); }); await page.goto(at("now"), { waitUntil: "load" }); await pause(1500); for (let i = 0; i < 26; i++) { await scrollBy(page, 260, 8); await pause(90); } note(`shifts-${size}`, await page.evaluate(() => window.__s)); await context.close(); }
});
await scene("speed", async () => {
  // A middling phone on a slow 4G line, and a computer on home broadband. Five cold loads of each.
  const LINES = { phone: [4, 150, 1.6e6 / 8, 750e3 / 8], desktop: [1, 40, 10e6 / 8, 10e6 / 8] };
  const cold = async (name, port, size) => { const runs = []; for (let i = 0; i < 6; i++) {
    const context = await open(browser, { size, theme: "light", sharp: size === "phone" ? 2 : 1 }); const page = await context.newPage(); const cdp = await context.newCDPSession(page); const [rate, latency, down, up] = LINES[size];
    await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: down, uploadThroughput: up }); await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    let bytes = 0, files = 0, loaded = 0; const kinds = {}; const type = {}; cdp.on("Network.responseReceived", (e) => { type[e.requestId] = e.type; }); cdp.on("Network.loadingFinished", (e) => { bytes += e.encodedDataLength; files += 1; const k = type[e.requestId] ?? "Other"; kinds[k] = (kinds[k] ?? 0) + e.encodedDataLength; });
    await page.addInitScript(() => { window.__p = { lcp: 0, block: 0, shift: 0 }; new PerformanceObserver((l) => { const e = l.getEntries().at(-1); window.__p.lcp = e.startTime; window.__p.what = `${e.element?.tagName}.${String(e.element?.className).slice(0, 30)} ${e.url?.split("/").pop() ?? ""}`; }).observe({ type: "largest-contentful-paint", buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__p.block += Math.max(0, e.duration - 50); }).observe({ type: "longtask", buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__p.shift += e.value; }).observe({ type: "layout-shift", buffered: true }); });
    const open_ = new Map(); cdp.on("Network.requestWillBeSent", (e) => open_.set(e.requestId, e.request.url)); cdp.on("Network.loadingFinished", (e) => open_.delete(e.requestId)); cdp.on("Network.loadingFailed", (e) => open_.delete(e.requestId));
    try { await page.goto(`http://localhost:${port}/`, { waitUntil: "load", timeout: 45000 }); } catch { note(`stuck-${name}-${size}-${i}`, [...open_.values()].slice(0, 12)); await context.close(); continue; } loaded = bytes; await pause(4000);
    runs.push({ ...(await page.evaluate(() => { const [n] = performance.getEntriesByType("navigation"), f = performance.getEntriesByName("first-contentful-paint")[0]; return { fcp: f?.startTime, load: n.loadEventEnd, ...window.__p }; })), atLoad: loaded, bytes, files, kinds }); await context.close(); }
    if (runs.length < 2) return note(`speed-${name}-${size}`, "no load ended"); runs.shift(); const mid = (key) => { const v = runs.map((r) => r[key]).sort((a, b) => a - b); return Math.round(v[v.length >> 1] * 1000) / 1000; };
    note(`speed-${name}-${size}`, { fcp: mid("fcp"), lcp: mid("lcp"), what: runs.at(-1).what, load: mid("load"), block: mid("block"), shift: mid("shift"), kbAtLoad: Math.round(mid("atLoad") / 1024), kb: Math.round(mid("bytes") / 1024), files: mid("files"), kinds: Object.fromEntries(Object.entries(runs.at(-1).kinds).map(([k, v]) => [k, Math.round(v / 1024)])) }); };
  for (const size of ["phone", "desktop"]) { await cold("today", TODAY, size); await cold("atlas", DAYS.now, size); }
});
await browser.close();
for (const px of [24, 32]) await scene(`letters-${px}`, async () => {
  const large = await chromium.launch({ args: ["--no-sandbox", `--blink-settings=defaultFontSize=${px}`] });
  for (const [width, height] of [[390, 844], [1440, 900]]) { const context = await open(large, { size: "desktop", theme: "dark" }); const page = await context.newPage(); await page.setViewportSize({ width, height }); await go(page); note(`letters-${px}-${width}`, { ...(await facts(page)), ...(await measure(page)) }); await shot(page, `letters-${px}-${width}`, { fullPage: true }); await context.close(); }
  await large.close();
});
await scene("webkit", async () => {
  const safari = await webkit.launch();
  for (const [size, theme] of [["desktop", "light"], ["phone", "dark"]]) { const context = await open(safari, { size, theme, sharp: size === "phone" ? 2 : 1 }); const page = await context.newPage(); const seen = watch(page); await go(page); note(`webkit-${size}`, { ...(await facts(page)), ...seen }); await shot(page, `webkit-${size}-${theme}`, { fullPage: true }); await to(page, ".sh-rm", 300); await page.getByRole("radio", { name: "Level" }).click(); await pause(600); await shot(page, `webkit-${size}-picked`); await to(page, ".sh-story", 200); await pause(900); await shot(page, `webkit-${size}-story`); if (size === "desktop") { await to(page, ".sh-rk", 80); await page.locator(".sh-rk-row").nth(1).click(); await pause(800); await shot(page, "webkit-open"); } await context.close(); }
  await safari.close();
});
