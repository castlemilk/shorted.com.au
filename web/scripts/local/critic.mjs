// Records the new look in use: frames of each act with their times, a clip, what moved (every
// animation with its length and easing), how smoothly, and what each kind of control does when
// it is pointed at, pressed and focused. Not a test. `up` first, then
//   node scripts/local/critic.mjs [--part acts|states|stills] [--view phone-light]
import { mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, devices } from "@playwright/test";
import { GATEWAY, SITE } from "./ports.mjs";
import { WEB } from "./services.mjs";

const { values } = parseArgs({ options: { view: { type: "string", multiple: true }, part: { type: "string", multiple: true }, only: { type: "string" } } });
const parts = values.part ?? ["acts", "states", "stills"];
const SCREENS = {
  phone: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
  desktop: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const change = (body) => fetch(`${GATEWAY}/__local/state`, { method: "POST", body: JSON.stringify(body) }).then(async (r) => { if (!r.ok) throw new Error(await r.text()); });
const slug = (words) => words.replace(/[^\w-]+/g, "_").slice(0, 80);
const out = path.join(WEB, "test-results/critic");
const seen = (locator) => locator.filter({ visible: true }).first();

/** Runs in the page: frames drawn, slow work, jumps, answers to a press, and what is animated. */
function meter() {
  const m = (window.__m = { on: false });
  m.start = () => Object.assign(m, { on: true, frames: [], long: [], shift: 0, shifts: [], press: [], anims: {} });
  const name = (node) => node ? `${node.tagName?.toLowerCase()}${typeof node.className === "string" && node.className ? "." + node.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}` : "?";
  let n = 0;
  const tick = (now) => {
    if (m.on) {
      m.frames.push(now);
      if (n++ % 3 === 0) for (const a of document.getAnimations()) {
        const t = a.effect?.getTiming(); const what = a.animationName ?? a.transitionProperty ?? "script";
        const key = `${name(a.effect?.target)}${a.effect?.pseudoElement ?? ""} ${what} ${t?.duration}ms ${t?.delay ? `after ${t.delay} ` : ""}${t?.easing === "linear" && a.effect.getKeyframes ? a.effect.getKeyframes()[0]?.easing : t?.easing}${t?.iterations === Infinity ? " for ever" : ""}`;
        m.anims[key] = (m.anims[key] ?? 0) + 1;
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const watch = (type, use, more) => { try { new PerformanceObserver((list) => { if (m.on) list.getEntries().forEach(use); }).observe({ type, ...more }); } catch { /* not in this browser */ } };
  watch("longtask", (e) => m.long.push(Math.round(e.duration)));
  watch("layout-shift", (e) => { m.shift += e.value; if (e.value > 0.01) m.shifts.push({ by: +e.value.toFixed(3), after: e.hadRecentInput, what: e.sources?.slice(0, 3).map((s) => name(s.node?.nodeType === 1 ? s.node : s.node?.parentElement)) }); });
  watch("event", (e) => { if (/^(pointerdown|pointerup|click|keydown|input)$/.test(e.name)) m.press.push([e.name, Math.round(e.duration)]); }, { durationThreshold: 16 });
  m.stop = () => {
    m.on = false;
    const gaps = m.frames.slice(1).map((t, i) => t - m.frames[i]);
    return { frames: gaps.length, slowest: Math.round(Math.max(0, ...gaps)), over34: gaps.filter((g) => g > 34).length, over100: gaps.filter((g) => g > 100).length, typical: +(gaps.sort((a, b) => a - b)[gaps.length >> 1] ?? 0).toFixed(1), long: m.long, shift: +m.shift.toFixed(3), shifts: m.shifts.slice(0, 6), press: m.press.sort((a, b) => b[1] - a[1]).slice(0, 5), anims: Object.keys(m.anims).slice(0, 40) };
  };
}

const MOMENTS = [0, 40, 80, 120, 160, 200, 260, 330, 420, 520, 700, 1000, 1400, 2000, 3000, 4500, 6000, 8000, 11000];

async function open(browser, view, { as, video, slow, motion = "no-preference" } = {}) {
  const [screen, theme] = view.split("-");
  const context = await browser.newContext({ ...SCREENS[screen], colorScheme: theme, baseURL: SITE, locale: "en-AU", timezoneId: "Australia/Melbourne", reducedMotion: motion, ...(video && { recordVideo: { dir: video, size: SCREENS[screen].viewport } }) });
  await context.route((url) => url.hostname !== "localhost" && !/^(data|blob):/.test(url.protocol), (route) => route.abort());
  await context.addInitScript(meter);
  const page = await context.newPage();
  page.setDefaultTimeout(6_000);
  if (as) await page.goto(`${SITE}/__local/sign-in?as=${as}&to=/robots.txt`);
  const cdp = await context.newCDPSession(page);
  if (slow) await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
  return { context, page, cdp, screen, theme };
}
const go = async (page, address) => { await page.goto(address, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => undefined); await wait(400); };
const middle = async (locator) => { const b = await locator.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, ...{ w: b.width, h: b.height, left: b.x, top: b.y } }; };
const scroll = async (page, by, ms) => { const steps = Math.max(1, Math.round(ms / 50)); for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, by / steps); await wait(50); } };
const press = async (page, locator, phone) => { const one = seen(locator); await one.scrollIntoViewIfNeeded(); if (phone) await one.tap(); else { const at = await middle(one); await page.mouse.move(at.x, at.y, { steps: 5 }); await wait(130); await page.mouse.down(); await wait(90); await page.mouse.up(); } };

/** scene: [who, address, [act, for how long, what]...]. `P` is true on a phone. */
const SCENES = {
  "home and down": { as: "member", steps: [
    ["the page arrives", 3500, async ({ page }) => { await page.goto("/", { waitUntil: "commit" }); }],
    ["a bead of the climb", 1200, async ({ page, P }) => { const bead = page.locator(".sh-climb-bead").nth(3); if (P) return bead.tap(); const b = await middle(bead); await page.mouse.move(b.x - 60, b.y - 20); await page.mouse.move(b.x, b.y, { steps: 8 }); }],
    ["scroll to the ranking", 1800, async ({ page, P }) => { const top = await page.locator(".sh-rk").evaluate((n) => n.getBoundingClientRect().top); await scroll(page, top - (P ? 90 : 110), 1000); }],
    ["along the lines", 1500, async ({ page, P }) => { if (P) return; const t = await middle(page.locator(".sh-rk-line").nth(1)); await page.mouse.move(t.left - 40, t.y, { steps: 4 }); for (let i = 0; i <= 26; i++) { await page.mouse.move(t.left + (t.w * i) / 26, t.y); await wait(32); } }],
    ["down the rows", 1000, async ({ page, P }) => { if (P) return; for (const i of [1, 2, 3, 4]) { const t = await middle(page.locator(".sh-rk-row").nth(i)); await page.mouse.move(t.left + 120, t.y, { steps: 5 }); await wait(90); } }],
    ["open a row", 1300, ({ page, P }) => press(page, page.locator(".sh-rk-row").nth(1), P)],
    ["open the next one", 1300, ({ page, P }) => press(page, page.locator(".sh-rk-row").nth(2), P)],
    ["and shut it", 1100, ({ page, P }) => press(page, page.locator(".sh-rk-row").nth(2), P)],
    ["order by change", 1500, ({ page, P }) => press(page, page.locator(".sh-rk-order").first(), P)],
    ["and back", 1500, ({ page, P }) => press(page, page.locator(".sh-rk-order").nth(1), P)],
    ["another period", 2200, ({ page, P }) => press(page, page.locator(".sh-rk").getByRole("radio", { name: "1Y", exact: true }), P)],
    ["ten more", 2200, ({ page, P }) => press(page, page.getByRole("button", { name: "Show 10 more" }), P)],
    ["on to the map", 2500, async ({ page }) => { const top = await page.locator(".sh-rm").evaluate((n) => n.getBoundingClientRect().top); await scroll(page, top - 80, 1300); }],
    ["over the tiles", 1300, async ({ page, P }) => { if (P) return; for (const i of [0, 1, 2, 3]) { const t = await middle(page.locator(".sh-rm-tile").nth(i)); await page.mouse.move(t.x, t.y, { steps: 6 }); await wait(120); } }],
    ["press a tile", 1200, ({ page, P }) => press(page, page.locator(".sh-rm-tile").nth(4), P)],
    ["and another", 1200, async ({ page, P }) => { const one = page.locator(".sh-rm-tile").nth(8); if (P) await one.tap({ force: true }); else await one.click({ force: true }); }],
    ["colour by level", 1500, async ({ page, P }) => { await page.keyboard.press("Escape"); await press(page, page.locator(".sh-rm").getByRole("radio", { name: "Level" }), P); }],
    ["open the stock", 3500, async ({ page, P }) => { await page.evaluate(() => document.querySelector(".sh-rk").scrollIntoView({ behavior: "instant" })); await press(page, page.locator(".sh-rk-row").nth(1), P); await wait(700); await press(page, page.locator(".sh-rk-li.is-open .sh-open"), P); }],
    ["back", 2500, ({ page }) => page.goBack({ waitUntil: "commit" })],
    ["down to the footer", 2500, async ({ page }) => { await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight })); }],
  ] },
  menus: { as: "member", at: "/", steps: [
    ["open the first menu", 900, async ({ page, P }) => { if (P) return press(page, page.locator(".sh-nav-toggle"), P); const b = await middle(seen(page.locator(".sh-nav-group button").first())); await page.mouse.move(b.x, b.y, { steps: 8 }); }],
    ["down its items", 1400, async ({ page, P }) => { if (P) { await press(page, page.locator(".sh-nav button").first(), P); return; } for (const i of [0, 1, 2, 3]) { const b = await middle(seen(page.locator(".sh-menu-items a").nth(i))); await page.mouse.move(b.x, b.y, { steps: 5 }); await wait(260); } }],
    ["across to the second", 900, async ({ page, P }) => { if (P) return; const b = await middle(seen(page.locator(".sh-nav-group button").nth(1))); await page.mouse.move(b.x, b.y, { steps: 10 }); }],
    ["away from it", 900, async ({ page, P }) => { if (P) return press(page, page.locator(".sh-nav-toggle"), P); await page.mouse.move(700, 800, { steps: 12 }); }],
    ["the member's menu", 900, ({ page, P }) => press(page, page.locator(".sh-header-tools button:has(img), .sh-header-tools [aria-haspopup]"), P)],
    ["close it", 700, ({ page }) => page.keyboard.press("Escape")],
    ["light to dark", 1200, ({ page, P }) => press(page, page.locator(".sh-header button").filter({ hasText: /toggle theme/i }), P)],
  ] },
  search: { as: "member", at: "/top", steps: [
    ["open it", 900, async ({ page, P }) => { if (P) return press(page, page.locator(".sh-header button[aria-label*=Search i], .sh-header button:has-text('Search')"), P); await page.keyboard.press("/"); }],
    ["type", 1800, async ({ page }) => { await page.keyboard.type("min", { delay: 110 }); }],
    ["down the answers", 900, async ({ page }) => { for (const _ of [1, 2, 3]) { await page.keyboard.press("ArrowDown"); await wait(140); } }],
    ["no such thing", 1500, async ({ page }) => { await page.keyboard.type("zzqq", { delay: 60 }); }],
    ["close", 700, ({ page }) => page.keyboard.press("Escape")],
    ["again, and choose", 3500, async ({ page, P }) => { if (P) await press(page, page.locator(".sh-header button[aria-label*=Search i], .sh-header button:has-text('Search')"), P); else await page.keyboard.press("/"); await wait(400); await page.keyboard.type("BHP", { delay: 90 }); await wait(700); await page.keyboard.press("Enter"); }],
  ] },
  "from the list to a stock": { as: "member", at: "/top", steps: [
    ["press a row", 3500, ({ page, P }) => press(page, page.locator("main a[href^='/shorts/']").nth(2), P)],
    ["another tab", 2500, ({ page, P }) => press(page, page.locator(".sh-stocktabs a").nth(1), P)],
    ["back", 2000, ({ page }) => page.goBack({ waitUntil: "commit" })],
    ["back to the list", 2500, ({ page }) => page.goBack({ waitUntil: "commit" })],
  ] },
  "a stock's chart": { as: "member", at: "/shorts/BHP", steps: [
    ["along the chart", 1400, async ({ page, P }) => { const c = seen(page.locator(".sh-scp [role=application]")); await c.scrollIntoViewIfNeeded(); const b = await middle(c); if (P) { await page.touchscreen.tap(b.x, b.top + 120); await wait(400); await page.touchscreen.tap(b.left + b.w * 0.75, b.top + 120); return; } for (let i = 0; i < 30; i++) { await page.mouse.move(b.left + b.w * (0.2 + i / 50), b.top + 130 + 20 * Math.sin(i / 4)); await wait(25); } }],
    ["drag over it", 1600, async ({ page, P }) => { if (P) return; const b = await middle(seen(page.locator(".sh-scp [role=application]"))); await page.mouse.move(b.left + b.w * 0.35, b.top + 140); await page.mouse.down(); for (let i = 0; i < 16; i++) { await page.mouse.move(b.left + b.w * (0.35 + i / 60), b.top + 140); await wait(25); } await page.mouse.up(); }],
    ["another period", 2200, ({ page, P }) => press(page, page.locator(".sh-scp [role=radio]").filter({ hasText: /^3M$|^6M$/ }), P)],
    ["short interest alone", 1500, ({ page, P }) => press(page, page.locator(".sh-scp .sh-seg-opt").nth(1), P)],
    ["divergence", 1200, async ({ page, P }) => { await press(page, page.locator(".sh-scp .sh-seg-opt").nth(0), P); await wait(300); await press(page, page.getByRole("button", { name: "Divergence" }), P); }],
    ["indicators", 1000, ({ page, P }) => press(page, page.getByRole("button", { name: /^Indicators/ }), P)],
    ["and away", 700, ({ page }) => page.keyboard.press("Escape")],
    ["favourite", 1500, ({ page, P }) => press(page, page.getByRole("button", { name: /^Favourite/ }), P)],
    ["and not", 1500, ({ page, P }) => press(page, page.getByRole("button", { name: /^Favourite/ }), P)],
    ["share", 1200, ({ page, P }) => press(page, page.getByRole("button", { name: /^Share/ }), P)],
    ["close share", 900, ({ page }) => page.keyboard.press("Escape")],
    ["down the page", 4000, ({ page }) => scroll(page, 3000, 3400)],
    ["the alert button", 3000, async ({ page, P }) => { await page.evaluate(() => window.scrollTo({ top: 0 })); await wait(200); await press(page, page.getByRole("link", { name: /^Set an alert/ }), P); }],
  ] },
  "lists and filters": { as: "member", at: "/screener", steps: [
    ["choose a ready-made screen", 2500, ({ page, P }) => press(page, page.locator("main button").filter({ hasText: /squeeze|rising|crowded|heavily|most shorted/i }), P)],
    ["sort by a column", 1500, ({ page, P }) => press(page, page.locator("main th button").nth(1), P)],
    ["open the filters", 1200, ({ page, P }) => press(page, page.locator(".sh-scr-toggle, main button:has-text('More')"), P)],
    ["the full list", 3000, async ({ page }) => { await page.goto("/shorts", { waitUntil: "commit" }); }],
    ["look for one", 1500, async ({ page }) => { const box = seen(page.locator("main input[type=search], main input[type=text], main input:not([type])")); await box.click(); await page.keyboard.type("gold", { delay: 90 }); }],
    ["battlegrounds", 2500, async ({ page }) => { await page.goto("/battlegrounds", { waitUntil: "commit" }); }],
    ["its second tab", 1500, ({ page, P }) => press(page, page.locator("main [role=tab]").nth(1), P)],
    ["strategies", 2500, async ({ page }) => { await page.goto("/strategies", { waitUntil: "commit" }); }],
    ["a card under the pointer", 1200, async ({ page, P }) => { if (P) return; const c = await middle(seen(page.locator("main a[href^='/strategies/']").nth(3))); await page.mouse.move(c.x, c.y, { steps: 10 }); }],
    ["open it", 3500, ({ page, P }) => press(page, page.locator("main a[href^='/strategies/']").nth(3), P)],
  ] },
  forms: { as: "member", at: "/portfolio", steps: [
    ["add a stock", 1000, ({ page, P }) => press(page, page.getByRole("button", { name: /add (a )?stock/i }), P)],
    ["look for it", 1800, async ({ page }) => { const box = page.getByPlaceholder(/search for a stock/i); await box.click(); await page.keyboard.type("BHP", { delay: 90 }); }],
    ["save with nothing in it", 1200, ({ page, P }) => press(page, page.getByRole("dialog").getByRole("button", { name: /add|save/i }).last(), P)],
    ["close", 800, ({ page }) => page.keyboard.press("Escape")],
    ["alerts", 2500, async ({ page }) => { await page.goto("/alerts?stock=WTC", { waitUntil: "commit" }); }],
    ["save one", 2500, ({ page, P }) => press(page, page.getByRole("button", { name: /^(create|save|set)\b.*(alert|monitor)/i }), P)],
    ["pause it", 1500, ({ page, P }) => press(page, page.getByRole("button", { name: /^Pause .*WTC/ }), P)],
    ["ask to delete it", 1000, ({ page, P }) => press(page, page.getByRole("button", { name: /^Delete .*WTC/ }), P)],
    ["delete", 1800, ({ page, P }) => press(page, page.getByRole("button", { name: "Delete alert" }), P)],
    ["ask the chat", 5000, async ({ page }) => { await page.goto("/chat", { waitUntil: "load" }); await wait(800); const box = seen(page.getByLabel("Message Shorted AI")); await box.fill("How heavily is BHP shorted?"); await box.press("Enter"); }],
  ] },
  "a slow line": { as: "member", at: "/", before: () => change({ conditions: [{ where: "page", delayMs: 1500 }, { where: "api", delayMs: 1500 }] }), after: () => change({ conditions: [], reset: true }), steps: [
    ["press a menu's page", 5000, ({ page, P }) => press(page, page.locator("main a[href^='/shorts/']").nth(1), P)],
    ["a tab", 4500, ({ page, P }) => press(page, page.locator(".sh-stocktabs a").nth(2), P)],
    ["housing", 5500, async ({ page }) => { await page.goto("/housing", { waitUntil: "commit" }); }],
    ["industry", 5500, async ({ page }) => { await page.goto("/industry-intelligence", { waitUntil: "commit" }); }],
  ] },
  "nothing answers": { as: "member", at: "/top", before: () => change({ conditions: ["Get", "List", "Search"].map((match) => ({ where: "api", match, status: 503 })) }), after: () => change({ conditions: [], reset: true }), steps: [
    ["another period", 2500, ({ page, P }) => press(page, page.getByRole("radio", { name: /6M|1Y|6 months/i }), P)],
    ["search", 2500, async ({ page, P }) => { if (P) await press(page, page.locator(".sh-header button[aria-label*=Search i], .sh-header button:has-text('Search')"), P); else await page.keyboard.press("/"); await wait(300); await page.keyboard.type("rio", { delay: 80 }); }],
    ["a stock", 4000, async ({ page }) => { await page.goto("/shorts/WTC", { waitUntil: "commit" }); }],
  ] },
};

const PAGES = ["/", "/top", "/shorts", "/shorts/BHP", "/shorts/BHP/short-interest", "/screener", "/industry-intelligence", "/industry/materials", "/strategies", "/strategies/canslim", "/housing", "/economy", "/pulse", "/battlegrounds", "/reports", "/learn", "/news", "/ownership", "/ownership/holders", "/politicians", "/portfolio", "/alerts", "/dashboards", "/chat", "/pricing", "/signin", "/features", "/themes"];

async function acts(browser, view) {
  const dir = path.join(out, "acts", view); mkdirSync(dir, { recursive: true });
  const all = [];
  for (const [scene, { as, at, before, after, steps }] of Object.entries(SCENES)) {
    if (values.only && !values.only.split(",").includes(scene)) continue;
    await change({ conditions: [], reset: true });
    // The clips are for a person to watch; one theme of each is enough.
    const film = view.endsWith("light") ? path.join(dir, "film") : undefined;
    const { context, page, cdp, screen } = await open(browser, view, { as, video: film });
    const P = screen === "phone";
    let frames = [];
    cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => { frames.push([metadata.timestamp * 1000, data]); void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined); });
    if (at) await go(page, at);
    await before?.();
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 55, maxWidth: P ? 390 : 1100, maxHeight: 900, everyNthFrame: 1 });
    for (const [i, [act, ms, run]] of steps.entries()) {
      const line = { scene, act, frames: [] };
      await page.evaluate(() => window.__m?.start()).catch(() => undefined);
      const first = frames.at(-1); frames = first ? [first] : [];
      const began = Date.now();
      try { await run({ page, P }); } catch (error) { line.problem = String(error.message).replace(/\u001b\[\d+m/g, "").split("\n").slice(0, 3).join(" ").slice(0, 260); }
      line.took = Date.now() - began;
      await wait(Math.max(300, ms - line.took));
      // A new page has a meter of its own that nobody started: it says nothing.
      line.measured = await page.evaluate(() => (window.__m?.on ? window.__m.stop() : null)).catch(() => null);
      line.at = page.url().replace(SITE, "");
      const kept = new Set();
      for (const moment of MOMENTS) {
        if (moment > ms + 400) break;
        const frame = frames.filter(([t]) => t <= began + moment + 8).at(-1) ?? frames[0];
        if (!frame || kept.has(frame)) continue;
        kept.add(frame);
        const file = `${slug(scene)}-${String(i + 1).padStart(2, "0")}-${slug(act)}-${String(moment).padStart(5, "0")}.jpg`;
        writeFileSync(path.join(dir, file), Buffer.from(frame[1], "base64"));
        line.frames.push([moment, Math.round(frame[0] - began), file]);
      }
      line.changes = frames.map(([t]) => Math.round(t - began)).filter((t) => t >= 0).slice(0, 80);
      all.push(line);
      writeFileSync(path.join(out, "acts", `${view}.json`), JSON.stringify(all, null, 1));
    }
    await after?.();
    await context.close();
    if (film) for (const file of readdirSync(film).filter((one) => !one.startsWith("scene-"))) renameSync(path.join(film, file), path.join(film, `scene-${slug(scene)}.webm`));
  }
  console.log(`${view}: ${all.length} acts, ${all.filter((one) => one.problem).length} that did not go through`);
}

/** The same acts on a phone four times slower, for their figures alone. */
async function slowPhone(browser) {
  const { context, page } = await open(browser, "phone-light", { as: "member", slow: 4 });
  const all = [];
  const measure = async (what, run) => { await page.evaluate(() => window.__m.start()); let problem; try { await run(); } catch (error) { problem = String(error.message).slice(0, 160); } all.push({ what, problem, ...(await page.evaluate(() => window.__m.stop()).catch(() => ({}))) }); };
  await go(page, "/robots.txt"); await measure("nothing at all", () => wait(2000));
  for (const address of values.only ? ["/"] : ["/", "/top", "/shorts/BHP", "/housing", "/industry-intelligence", "/strategies"]) {
    await go(page, address); await wait(1500);
    await measure(`${address}, left alone`, () => wait(2500));
    await measure(`${address}, scroll`, () => scroll(page, 3000, 3000));
    await measure(`${address}, open the menu`, async () => { await page.evaluate(() => window.scrollTo({ top: 0 })); await seen(page.locator(".sh-nav-toggle")).tap(); await wait(900); });
  }
  await go(page, "/"); await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight })); await wait(2500);
  await measure("the footer", () => wait(6000));
  await go(page, "/shorts/BHP"); await wait(1500);
  await measure("the chart's period", async () => { await seen(page.locator(".sh-scp [role=radio]").filter({ hasText: /^3M$|^6M$/ })).tap(); await wait(1500); });
  mkdirSync(path.join(out, "acts"), { recursive: true });
  writeFileSync(path.join(out, "acts", "slow-phone.json"), JSON.stringify(all, null, 1));
  await context.close();
}

/** Every kind of control on these pages, at rest, under the pointer, pressed, and with the keyboard on it. */
async function states(browser, view) {
  const dir = path.join(out, "states", view); mkdirSync(dir, { recursive: true });
  const { context, page, cdp } = await open(browser, view, { as: "member" });
  const all = []; const done = new Set();
  const LOOK = ["backgroundColor", "backgroundImage", "borderTopColor", "borderBottomColor", "color", "boxShadow", "transform", "outlineStyle", "outlineColor", "outlineWidth", "textDecorationLine", "opacity", "cursor"];
  for (const address of PAGES) {
    await go(page, address);
    await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getTiming().iterations === Infinity && a.cancel()));
    const kinds = await page.evaluate(() => {
      const found = [];
      for (const el of document.querySelectorAll("a[href], button, input, select, textarea, summary, [role=radio], [role=tab], [role=button], [tabindex='0']")) {
        const b = el.getBoundingClientRect(); const style = getComputedStyle(el);
        if (b.width < 8 || b.height < 8 || style.visibility === "hidden" || style.display === "none" || el.disabled) continue;
        const own = (typeof el.className === "string" ? el.className : "").split(/\s+/).filter((c) => c.startsWith("sh-") || c.startsWith("is-")).join(".");
        let up = el.parentElement; while (up && !(typeof up.className === "string" && /\bsh-/.test(up.className))) up = up.parentElement;
        const near = up ? up.className.split(/\s+/).find((c) => c.startsWith("sh-")) : "";
        const kind = `${near} ${el.tagName.toLowerCase()}${own ? "." + own : ""}`;
        if (found.some((one) => one.kind === kind)) continue;
        el.dataset.kind = kind; found.push({ kind, text: (el.innerText || el.ariaLabel || el.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 40), w: Math.round(b.width), h: Math.round(b.height) });
      }
      return found;
    });
    for (const one of kinds) {
      if (done.has(one.kind)) continue; done.add(one.kind);
      const el = page.locator(`[data-kind=${JSON.stringify(one.kind)}]`).first();
      const line = { address, ...one, pictures: [] };
      try {
        await page.mouse.move(2, 2); await el.scrollIntoViewIfNeeded({ timeout: 1500 }); await wait(120);
        const b = await el.boundingBox(); if (!b || b.width > 1300 && b.height > 300) continue;
        const clip = { x: Math.max(0, b.x - 10), y: Math.max(0, b.y - 10), width: Math.min(b.width + 20, 460), height: Math.min(b.height + 20, 200) };
        const { root } = await cdp.send("DOM.getDocument"); const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: `[data-kind=${JSON.stringify(one.kind)}]` });
        await cdp.send("CSS.enable");
        const looks = {};
        // Told to be hovered, pressed or focused, so nothing on the page opens or goes away.
        for (const [state, forced] of [["rest", []], ["hover", ["hover"]], ["pressed", ["hover", "active"]], ["focus", ["focus", "focus-visible", "focus-within"]]]) {
          await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: forced }); await wait(360);
          looks[state] = await el.evaluate((node, keys) => { const s = getComputedStyle(node); const inside = [...node.querySelectorAll("*")].slice(0, 25).map((n) => { const t = getComputedStyle(n); return [t.color, t.backgroundColor, t.transform, t.opacity, t.borderTopColor, t.textDecorationLine].join("|"); }).join("/"); return { ...Object.fromEntries(keys.map((k) => [k, s[k]])), inside }; }, LOOK);
          const file = `${slug(one.kind)}-${state}.png`; await page.screenshot({ path: path.join(dir, file), clip }); line.pictures.push(file);
        }
        await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
        const differs = (a, b) => Object.keys(looks[a]).filter((k) => looks[a][k] !== looks[b][k]);
        Object.assign(line, { hover: differs("rest", "hover"), pressed: differs("hover", "pressed"), focus: differs("rest", "focus"), cursor: looks.rest.cursor, transition: await el.evaluate((node) => { const s = getComputedStyle(node); return `${s.transitionProperty} ${s.transitionDuration} ${s.transitionTimingFunction}`; }) });
      } catch (error) { line.problem = String(error.message).slice(0, 160); }
      all.push(line);
    }
    writeFileSync(path.join(out, "states", `${view}.json`), JSON.stringify(all, null, 1));
  }
  await context.close();
  console.log(`${view}: ${all.length} kinds of control`);
}

async function stills(browser, view) {
  const dir = path.join(out, "stills", view); mkdirSync(dir, { recursive: true });
  const { context, page } = await open(browser, view, { as: "member", motion: "reduce" });
  for (const address of PAGES) {
    try { await go(page, address); await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((done) => setTimeout(done, 60)); } window.scrollTo(0, 0); }); await wait(500);
      await page.screenshot({ path: path.join(dir, `${slug(address) || "home"}.jpg`), type: "jpeg", quality: 70, fullPage: true }); } catch (error) { console.log(view, address, String(error.message).slice(0, 120)); }
  }
  await context.close();
}

const browser = await chromium.launch();
await change({ look: "everyone", reset: true });
for (let same = 0, tries = 0; same < 3; tries++) {
  if (tries > 60) throw new Error("the look did not change");
  same = (await (await fetch(`${SITE}/top`)).text()).includes("sh-header") ? same + 1 : 0;
  await wait(1_500);
}
if (parts.includes("acts")) { for (const view of values.view ?? ["phone-light", "desktop-light", "desktop-dark", "phone-dark"]) await acts(browser, view); await change({ conditions: [], reset: true }); await slowPhone(browser); }
if (parts.includes("stills")) for (const view of values.view ?? ["desktop-dark", "phone-dark", "desktop-light", "phone-light"]) await stills(browser, view);
if (parts.includes("states")) for (const view of values.view ?? ["desktop-light", "desktop-dark"]) await states(browser, view);
await browser.close();
