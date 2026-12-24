// Photographs every page of the redesign in real browsers and writes down what is wrong with
// each: a horizontal overflow, a script error, a failed request, a broken picture.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const need = createRequire(join(here, "../../web/package.json"));
const { chromium, firefox } = need("playwright");
const { encode } = await import(join(here, "../../web/node_modules/next-auth/jwt.js"));

const OUT = process.argv[2], SITE = "http://localhost:3020";
const PAGES = readFileSync(join(here, "pages.txt"), "utf8").trim().split("\n");
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const rows = [], notes = []; let mode = "";
const file = (path) => (path === "/" ? "home" : path.slice(1).replace(/[^\w-]+/g, "_"));

async function open(browser, { size, theme, session, video }) {
  const context = await browser.newContext({
    viewport: SIZES[size], colorScheme: theme, deviceScaleFactor: 1, bypassCSP: false,
    ...(size === "phone" && { isMobile: true, hasTouch: true }),
  });
  // Chromium drops a cookie sent as an extra header; on localhost it takes a secure one.
  if (session) await context.addCookies([{ name: cookieName, value: session.slice(cookieName.length + 1), url: "https://localhost", httpOnly: true, secure: true, sameSite: "Lax" }]);
  await context.addInitScript((t) => { try { localStorage.setItem("theme", t); } catch {} }, theme);
  // Only this machine. No analytics, no sign-in service, nothing leaves the container.
  await context.route((url) => url.hostname !== "localhost", (route) => route.abort());
  return context;
}

function watch(page) {
  const seen = { errors: [], failed: [] };
  page.on("pageerror", (e) => seen.errors.push(String(e.message).slice(0, 220)));
  page.on("console", (m) => { if (m.type() === "error" && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) seen.errors.push(m.text().slice(0, 220)); });
  page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(SITE)) seen.failed.push(`${r.status()} ${r.url().slice(SITE.length, SITE.length + 90)}`); });
  return seen;
}

/** Scroll through, so lazy pictures and charts below the fold are there. */
async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  await page.evaluate(async () => {
    const step = innerHeight * 0.8;
    for (let y = 0; y < document.documentElement.scrollHeight && y < 30000; y += step) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
    scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 250));
  });
}

const measure = (page) => page.evaluate((screen) => {
  const innerWidth = screen;
  const wide = document.documentElement.scrollWidth - innerWidth;
  const label = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(" ").slice(0, 2).join(".")}`;
  const past = wide > 0 ? [...document.querySelectorAll("body *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1; }).slice(0, 6).map(label) : [];
  // Text cut by its own box without an ellipsis, and text painted on text's own colour.
  const cut = [...document.querySelectorAll("h1,h2,h3,p,button,a,td,th,dt,dd,label")].filter((e) => {
    const s = getComputedStyle(e);
    return e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 && s.overflowX === "hidden" && s.textOverflow !== "ellipsis" && !e.closest(".sh-visually-hidden,.sr-only") && s.clip === "auto";
  }).slice(0, 5).map((e) => `${label(e)} "${e.textContent.trim().slice(0, 40)}"`);
  const small = innerWidth < 500 ? [...document.querySelectorAll("main button, main a.sh-btn, main select, main input")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.height < 24 || b.width < 24) && !e.closest(".sh-visually-hidden,.sr-only"); }).slice(0, 5).map((e) => `${label(e)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`) : [];
  const broken = [...document.images].filter((i) => i.complete && i.src.startsWith(location.origin) && !i.naturalWidth && i.getClientRects().length).map((i) => i.src.slice(location.origin.length)).slice(0, 5);
  return { uplift: !!document.querySelector(".sh-root"), h1: document.querySelector("h1")?.textContent.trim().slice(0, 70) ?? "", height: document.documentElement.scrollHeight, wide, past, cut, small, broken };
}, page.viewportSize().width);

async function pictures(browser, look) {
  const { size, theme, pages, name, session } = look;
  const dir = join(OUT, name); mkdirSync(dir, { recursive: true });
  const context = await open(browser, look);
  const queue = [...pages];
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let path; (path = queue.shift()); ) {
      const page = await context.newPage(); const seen = watch(page);
      const row = { look: name, path };
      try {
        const answer = await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 });
        await settle(page);
        Object.assign(row, { status: answer?.status(), at: page.url().slice(SITE.length) }, await measure(page));
        await page.screenshot({ path: join(dir, `${file(path)}.jpg`), type: "jpeg", quality: 62, ...(row.height < 16000 ? { fullPage: true } : { fullPage: true, clip: { x: 0, y: 0, width: SIZES[size].width, height: 16000 } }) });
      } catch (e) { row.broke = String(e.message).slice(0, 200); }
      row.errors = [...new Set(seen.errors)].slice(0, 6); row.failed = [...new Set(seen.failed)].slice(0, 6);
      rows.push(row); await page.close();
    }
  }));
  await context.close();
  writeFileSync(join(OUT, "pages.json"), JSON.stringify(rows, null, 1));
  console.log(`${name}: ${pages.length} pages`);
}

/** One named step on a live page; a step that fails is a finding, not the end of the run. */
async function steps(browser, look, list) {
  mode = look.name;
  const dir = join(OUT, "acts"); mkdirSync(dir, { recursive: true });
  const context = await open(browser, look);
  for (const [name, path, act, full] of list) {
    const page = await context.newPage(); const seen = watch(page); const id = `${look.name}-${name}`;
    let found; try {
      await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 });
      await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
      found = await act(page);
      await page.screenshot({ path: join(dir, `${id}.jpg`), type: "jpeg", quality: 78, fullPage: !!full });
    } catch (e) { found = "FAILED " + String(e.message).slice(0, 260); await page.screenshot({ path: join(dir, `${id}-failed.jpg`), type: "jpeg", quality: 60 }).catch(() => {}); }
    notes.push({ id, path, found: found ?? "ok", errors: [...new Set(seen.errors)].slice(0, 4) });
    console.log(id, JSON.stringify(found ?? "ok"));
    await page.close();
  }
  await context.close();
  writeFileSync(join(OUT, `acts-${PART.replace(" ", "-")}.json`), JSON.stringify(notes, null, 1));
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const chartHover = async (page) => {
  const chart = page.locator('[role="application"]').first();
  await chart.scrollIntoViewIfNeeded(); const b = await chart.boundingBox();
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.3); await pause(300);
};
const press = (page, name) => page.getByRole("button", { name, exact: true }).first().click();

const desktop = [
  ["menu-products", "/", async (p) => { await p.locator(".sh-nav-trigger").nth(0).hover(); await pause(500); await p.locator(".sh-menu:not([hidden]) .sh-menu-item").nth(1).hover(); await pause(700); }],
  ["menu-views", "/", async (p) => { await p.locator(".sh-nav-trigger").nth(1).hover(); await pause(1000); return p.locator(".sh-menu:not([hidden])").evaluate((e) => { const b = e.getBoundingClientRect(); return { left: b.left, right: b.right, bottom: b.bottom }; }); }],
  ["menu-escape", "/", async (p) => { await p.locator(".sh-nav-trigger").nth(0).focus(); await p.keyboard.press("Enter"); await pause(200); const open = await p.locator(".sh-menu:not([hidden])").count(); await p.keyboard.press("Escape"); await pause(200); return { open, after: await p.locator(".sh-menu:not([hidden])").count(), focus: await p.evaluate(() => document.activeElement?.textContent) }; }],
  ["header-scrolled", "/", async (p) => { await p.mouse.wheel(0, 1400); await pause(700); }],
  ["footer", "/", async (p) => { await p.evaluate(() => scrollTo(0, 1e6)); await pause(2500); }],
  ["search", "/top", async (p) => { const i = p.locator(".sh-header-search input, .sh-header-search button").first(); await i.click(); await p.keyboard.type("bhp"); await pause(1500); }],
  ["theme-switch", "/top", async (p) => { const was = await p.evaluate(() => document.documentElement.className); await p.locator(".sh-header-tools button").filter({ hasText: /theme/i }).first().click(); await pause(300); const item = p.getByRole("menuitem", { name: /light/i }); if (await item.count()) await item.click(); await pause(500); return { was, now: await p.evaluate(() => document.documentElement.className) }; }],
  ["chart-hover", "/shorts/BHP", async (p) => { await chartHover(p); return p.locator('[role="application"]').first().textContent().then((t) => t.slice(0, 200)); }],
  ["chart-candles", "/shorts/BHP", async (p) => { await press(p, "Candles"); await chartHover(p); }],
  ["chart-divergence", "/shorts/BHP", async (p) => { await press(p, "Divergence"); await chartHover(p); }],
  ["chart-indicators", "/shorts/BHP", async (p) => { await p.getByRole("button", { name: /^Indicators/ }).first().click(); await pause(500); }],
  ["chart-draw", "/shorts/BHP", async (p) => { await press(p, "Trend line"); const c = p.locator('[role="application"]').first(); await c.scrollIntoViewIfNeeded(); const b = await c.boundingBox(); await p.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.35); await p.mouse.down(); await p.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.2, { steps: 8 }); await p.mouse.up(); await pause(300); return p.locator(".sh-drawrow").textContent(); }],
  ["chart-2y", "/shorts/BHP", async (p) => { await p.getByRole("radio", { name: "2Y" }).first().click(); await pause(1500); await chartHover(p); }],
  ["signals-chart", "/strategies/canslim/signals", async (p) => { await p.locator("#signals-evidence").scrollIntoViewIfNeeded(); await pause(1500); }],
  ["map-hover", "/", async (p) => { const m = p.locator("a[href^='/shorts/'] >> visible=true").last(); await m.scrollIntoViewIfNeeded(); await m.hover(); await pause(400); }],
];
const phone = [
  ["menu", "/", async (p) => { await p.getByRole("button", { name: "Open menu" }).click(); await pause(500); }],
  ["menu-products", "/", async (p) => { await p.getByRole("button", { name: "Open menu" }).click(); await p.locator(".sh-nav-trigger").nth(0).click(); await pause(700); }],
  ["footer", "/", async (p) => { await p.evaluate(() => scrollTo(0, 1e6)); await pause(2500); }],
  ["chart-touch", "/shorts/BHP", async (p) => { const c = p.locator('[role="application"]').first(); await c.scrollIntoViewIfNeeded(); const b = await c.boundingBox(); await p.touchscreen.tap(b.x + b.width * 0.6, b.y + b.height * 0.3); await pause(400); }],
  ["chart-indicators", "/shorts/BHP", async (p) => { await p.getByRole("button", { name: /^Indicators/ }).first().click(); await pause(500); }],
];

// A made-up member, signed with this run's own throwaway secret.
const cookieName = "__Secure-next-auth.session-token";
const session = `${cookieName}=${await encode({ secret: process.env.NEXTAUTH_SECRET, salt: cookieName, maxAge: 7200, token: { id: "sample-member", sub: "sample-member", name: "Sam Sample", email: "sam@example.test", emailVerified: true, isAdmin: false } })}`;
const MEMBER = ["/", "/portfolio", "/dashboards", "/developer", "/chat", "/alerts", "/pricing", "/strategies/my", "/discord/settings", "/welcome", "/shorts/BHP", "/shorts/BHP/community", "/oauth/authorize"];
const ART = ["/", "/strategies", "/themes", "/housing", "/economy", "/signin", "/signup", "/learn", "/reports", "/docs/api", "/pricing"];

// Two jobs share the work, PART=desktop and PART=phone; PART=clips follows the phone one.
const PART = process.env.PART ?? "desktop phone";
const sizes = Object.keys(SIZES).filter((size) => PART.includes(size));
const c = sizes.length ? await chromium.launch() : null;
for (const theme of ["dark", "light"]) for (const size of sizes) {
  await steps(c, { name: `${size}-${theme}`, size, theme }, size === "phone" ? phone : desktop);
}
for (const theme of ["dark", "light"]) for (const size of sizes) {
  await pictures(c, { name: `${size}-${theme}`, size, theme, pages: PAGES });
  await pictures(c, { name: `member-${size}-${theme}`, size, theme, pages: MEMBER, session });
}
await c?.close();

if (PART.includes("clips")) {
  const w = await firefox.launch();
  const clips = ART.map((path) => [`clip-${file(path)}`, path, async (p) => {
    if (path === "/") await p.evaluate(() => scrollTo(0, 1e6));
    await pause(3000);
    const read = () => p.evaluate(() => [...document.querySelectorAll("video")].filter((v) => v.offsetParent).map((v) => ({ src: v.currentSrc.split("/").pop(), t: +v.currentTime.toFixed(2), ready: v.readyState, paused: v.paused, opacity: getComputedStyle(v).opacity, error: v.error?.message })));
    const before = await read();
    await p.screenshot({ path: join(OUT, "acts", `${mode}-${path === "/" ? "footer" : file(path)}-a.jpg`), type: "jpeg", quality: 78 });
    await pause(2500);
    return { before, after: await read() };
  }]);
  for (const theme of ["dark", "light"]) await steps(w, { name: `clips-${theme}`, size: "desktop", theme }, clips);
  await w.close();
}
